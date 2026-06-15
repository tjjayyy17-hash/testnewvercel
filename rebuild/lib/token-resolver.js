import {
  cleanContractId,
  getToken,
  hasConfiguredToken,
  normalizeToken
} from "./selfhost.js";
import { PublicKey } from "@solana/web3.js";

const JUPITER_TOKEN_ENDPOINTS = [
  process.env.JUPITER_TOKENS_API_URL || "https://lite-api.jup.ag/tokens/v2/search",
  "https://api.jup.ag/tokens/v2/search"
];

const SOLANA_RPC_ENDPOINTS = [
  process.env.SOLANA_RPC_URL,
  process.env.NEXT_PUBLIC_SOLANA_RPC_URL,
  "https://api.mainnet-beta.solana.com"
];

const METADATA_PROGRAM_ID = "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s";
const FETCH_TIMEOUT_MS = positiveInt(process.env.TOKEN_FETCH_TIMEOUT_MS, 1200);
const JUPITER_CACHE_TTL_MS = positiveInt(process.env.JUPITER_CACHE_TTL_MS, 6 * 60 * 60 * 1000);
const JUPITER_NEGATIVE_CACHE_TTL_MS = positiveInt(process.env.JUPITER_NEGATIVE_CACHE_TTL_MS, 5 * 60 * 1000);
const JUPITER_RATE_LIMIT_COOLDOWN_MS = positiveInt(process.env.JUPITER_RATE_LIMIT_COOLDOWN_MS, 90 * 1000);
const JUPITER_REQUEST_GAP_MS = positiveInt(process.env.JUPITER_REQUEST_GAP_MS, 350);
const JUPITER_CACHE_MAX_ENTRIES = positiveInt(process.env.JUPITER_CACHE_MAX_ENTRIES, 2000);

const jupiterState =
  globalThis.__moonshotJupiterResolverState ||
  (globalThis.__moonshotJupiterResolverState = {
    cache: new Map(),
    pending: new Map(),
    queue: Promise.resolve(),
    nextRequestAt: 0,
    rateLimitedUntil: 0
  });

export async function resolveToken(contractId) {
  const clean = cleanContractId(contractId);
  if (!clean) {
    return getToken(clean);
  }

  if (hasConfiguredToken(clean)) {
    return getToken(clean);
  }

  const solanaMetadata = await fetchSolanaTokenMetadata(clean).catch(() => null);
  if (solanaMetadata) {
    return tokenFromSolanaMetadata(solanaMetadata, clean);
  }

  const jupiterToken = await fetchJupiterToken(clean).catch(() => null);
  if (jupiterToken) {
    return tokenFromJupiter(jupiterToken, clean);
  }

  return getToken(clean);
}

export async function fetchJupiterToken(contractId) {
  const clean = cleanContractId(contractId);
  if (!clean) {
    return null;
  }

  const cached = readJupiterCache(clean);
  if (cached?.fresh) {
    return cached.value;
  }
  if (jupiterState.pending.has(clean)) {
    return jupiterState.pending.get(clean);
  }

  const lookup = fetchJupiterTokenUncached(clean, cached?.value)
    .then((value) => {
      writeJupiterCache(clean, value);
      return value;
    })
    .catch((error) => {
      if (cached?.value) {
        return cached.value;
      }
      if (isJupiterRateLimited(error)) {
        writeJupiterCache(clean, null);
        return null;
      }
      throw error;
    })
    .finally(() => {
      jupiterState.pending.delete(clean);
    });

  jupiterState.pending.set(clean, lookup);
  return lookup;
}

async function fetchJupiterTokenUncached(clean, staleValue) {
  if (Date.now() < jupiterState.rateLimitedUntil) {
    return staleValue || null;
  }

  const endpoints = Array.from(new Set(JUPITER_TOKEN_ENDPOINTS.filter(Boolean)));
  const candidates = [];
  for (const endpoint of endpoints) {
    try {
      candidates.push(...(await fetchJupiterEndpoint(endpoint, clean)));
    } catch (error) {
      if (isJupiterRateLimited(error)) {
        break;
      }
    }
  }

  const exact = candidates.find((item) => String(item?.id || item?.address || item?.mint || "") === clean);
  if (exact) {
    return exact;
  }

  return candidates[0] || null;
}

async function fetchJupiterEndpoint(endpoint, clean) {
  const url = new URL(endpoint);
  url.searchParams.set("query", clean);

  const headers = {
    accept: "application/json"
  };
  if (process.env.JUPITER_API_KEY) {
    headers["x-api-key"] = process.env.JUPITER_API_KEY;
  }

  const response = await scheduleJupiterFetch(() =>
    fetchWithTimeout(url, {
      headers,
      next: { revalidate: 3600 }
    })
  );
  if (response.status === 429) {
    noteJupiterRateLimit(response);
    throw new JupiterRateLimitError();
  }
  if (!response.ok) {
    return [];
  }

  const json = await response.json();
  return Array.isArray(json) ? json : Array.isArray(json?.data) ? json.data : [];
}

function readJupiterCache(clean) {
  const entry = jupiterState.cache.get(clean);
  if (!entry) {
    return null;
  }
  if (entry.expiresAt > Date.now()) {
    return { fresh: true, value: entry.value };
  }
  return { fresh: false, value: entry.value };
}

function writeJupiterCache(clean, value) {
  trimJupiterCache();
  const ttl = value ? JUPITER_CACHE_TTL_MS : JUPITER_NEGATIVE_CACHE_TTL_MS;
  jupiterState.cache.set(clean, {
    value,
    expiresAt: Date.now() + ttl
  });
}

function trimJupiterCache() {
  while (jupiterState.cache.size >= JUPITER_CACHE_MAX_ENTRIES) {
    const oldestKey = jupiterState.cache.keys().next().value;
    if (!oldestKey) {
      return;
    }
    jupiterState.cache.delete(oldestKey);
  }
}

async function scheduleJupiterFetch(task) {
  const run = async () => {
    if (Date.now() < jupiterState.rateLimitedUntil) {
      throw new JupiterRateLimitError();
    }
    const waitMs = Math.max(0, jupiterState.nextRequestAt - Date.now());
    if (waitMs > 0) {
      await delay(waitMs);
    }
    jupiterState.nextRequestAt = Date.now() + JUPITER_REQUEST_GAP_MS;
    return task();
  };

  const previous = jupiterState.queue.catch(() => null);
  const current = previous.then(run, run);
  jupiterState.queue = current.catch(() => null);
  return current;
}

function noteJupiterRateLimit(response) {
  const retryAfterMs = retryAfterToMs(response.headers.get("retry-after"));
  jupiterState.rateLimitedUntil = Math.max(
    jupiterState.rateLimitedUntil,
    Date.now() + Math.max(retryAfterMs, JUPITER_RATE_LIMIT_COOLDOWN_MS)
  );
}

function retryAfterToMs(value) {
  const raw = String(value || "").trim();
  if (!raw) {
    return 0;
  }
  const seconds = Number.parseInt(raw, 10);
  if (Number.isFinite(seconds)) {
    return Math.max(0, seconds * 1000);
  }
  const date = Date.parse(raw);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : 0;
}

function isJupiterRateLimited(error) {
  return error instanceof JupiterRateLimitError;
}

class JupiterRateLimitError extends Error {
  constructor() {
    super("Jupiter token API rate limited");
    this.name = "JupiterRateLimitError";
  }
}

export function tokenFromJupiter(item, contractId) {
  const clean = cleanContractId(contractId || item?.id || item?.address || item?.mint);
  const name = cleanTokenText(item?.name, "Moonshot Token");
  const symbol = cleanTokenText(item?.symbol, "MOON").toUpperCase();
  const remoteImage = allowedTokenImageURL(item?.icon || item?.logoURI || item?.logo || item?.image);

  return normalizeToken({
    contractId: clean,
    name,
    symbol,
    description: descriptionFromJupiter(item, name, symbol),
    image: remoteImage ? `/api/token-image?ca=${encodeURIComponent(clean)}` : "/tokens/default/logo.svg",
    remoteImage,
    yesVotes: seededCount(clean, 360, 840),
    noVotes: seededCount(`${clean}:no`, 70, 230),
    xp: 26,
    holderCount: item?.holderCount,
    liquidity: item?.liquidity,
    mcap: item?.mcap || item?.fdv,
    source: "jupiter"
  });
}

export async function fetchSolanaTokenMetadata(contractId) {
  const clean = cleanContractId(contractId);
  if (!clean) {
    return null;
  }

  let mint;
  try {
    mint = new PublicKey(clean);
  } catch (_) {
    return null;
  }

  const programId = new PublicKey(METADATA_PROGRAM_ID);
  const [metadataAddress] = PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), programId.toBuffer(), mint.toBuffer()],
    programId
  );

  const endpoints = Array.from(new Set(SOLANA_RPC_ENDPOINTS.filter(Boolean)));
  for (const endpoint of endpoints) {
    try {
      const account = await rpcOne(endpoint, "getAccountInfo", [
        metadataAddress.toBase58(),
        {
          encoding: "base64",
          commitment: "confirmed"
        }
      ]);
      const encoded = Array.isArray(account?.data) ? account.data[0] : account?.data;
      if (!encoded) {
        continue;
      }

      const parsed = parseMetadataAccount(Buffer.from(encoded, "base64"));
      if (!parsed?.name && !parsed?.symbol && !parsed?.uri) {
        continue;
      }

      const json = parsed.uri ? await fetchAllowedMetadataJSON(parsed.uri).catch(() => null) : null;
      return {
        ...parsed,
        json,
        metadataAddress: metadataAddress.toBase58()
      };
    } catch (_) {
      // Try the next allowed Solana RPC endpoint.
    }
  }

  return null;
}

export function tokenFromSolanaMetadata(metadata, contractId) {
  const clean = cleanContractId(contractId);
  const json = metadata?.json || {};
  const name = cleanTokenText(json.name || metadata?.name, "Moonshot Token");
  const symbol = cleanTokenText(json.symbol || metadata?.symbol, "MOON").toUpperCase();
  const remoteImage = allowedTokenImageURL(json.image || metadata?.image);

  return normalizeToken({
    contractId: clean,
    name,
    symbol,
    description: descriptionFromSolanaMetadata(metadata, name, symbol),
    image: remoteImage ? `/api/token-image?ca=${encodeURIComponent(clean)}` : "/tokens/default/logo.svg",
    remoteImage,
    metadataUri: metadata?.uri || "",
    yesVotes: seededCount(clean, 360, 840),
    noVotes: seededCount(`${clean}:no`, 70, 230),
    xp: 26,
    source: "solana-metadata"
  });
}

export function allowedTokenImageURL(value) {
  const raw = String(value || "").trim();
  if (!raw) {
    return "";
  }

  const ipfs = ipfsGatewayURL(raw);
  if (ipfs) {
    return ipfs;
  }

  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    const isJupiter =
      host === "jup.ag" ||
      host.endsWith(".jup.ag") ||
      host === "jupiter.ag" ||
      host.endsWith(".jupiter.ag");

    if ((url.protocol === "https:" || url.protocol === "http:") && (isAllowedIPFSHost(host) || isJupiter)) {
      return url.toString();
    }
  } catch (_) {
    return "";
  }

  return "";
}

export async function fetchAllowedImage(url) {
  const safeURL = allowedTokenImageURL(url);
  if (!safeURL) {
    return null;
  }

  const response = await fetchWithTimeout(safeURL, {
    headers: {
      accept: "image/avif,image/webp,image/png,image/jpeg,image/svg+xml,image/*;q=0.8"
    },
    next: { revalidate: 86400 }
  });
  if (!response.ok) {
    return null;
  }

  const contentType = response.headers.get("content-type") || "";
  if (!contentType.toLowerCase().startsWith("image/")) {
    return null;
  }

  return {
    body: await response.arrayBuffer(),
    contentType
  };
}

async function fetchAllowedMetadataJSON(uri) {
  const safeURL = allowedMetadataURL(uri);
  if (!safeURL) {
    return null;
  }

  const response = await fetchWithTimeout(safeURL, {
    headers: {
      accept: "application/json,text/plain;q=0.8,*/*;q=0.5"
    },
    next: { revalidate: 86400 }
  });
  if (!response.ok) {
    return null;
  }

  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch (_) {
    return null;
  }
}

function allowedMetadataURL(value) {
  const ipfs = ipfsGatewayURL(value);
  if (ipfs) {
    return ipfs;
  }

  try {
    const url = new URL(String(value || "").trim());
    if ((url.protocol === "https:" || url.protocol === "http:") && isAllowedIPFSHost(url.hostname.toLowerCase())) {
      return url.toString();
    }
  } catch (_) {
    return "";
  }

  return "";
}

function descriptionFromJupiter(item, name, symbol) {
  const direct = cleanTokenText(item?.description || item?.extensions?.description || "", "");
  if (direct) {
    return direct;
  }
  const launchpad = cleanTokenText(item?.launchpad || item?.metaLaunchpad || "", "");
  if (launchpad) {
    return `${name} (${symbol}) is a Solana token found via Jupiter token metadata from ${launchpad}.`;
  }
  return `${name} (${symbol}) is a Solana token found via Jupiter token metadata.`;
}

function descriptionFromSolanaMetadata(metadata, name, symbol) {
  const json = metadata?.json || {};
  const direct = cleanTokenText(json.description, "");
  if (direct) {
    return direct;
  }
  return `${name} (${symbol}) is a Solana token found from on-chain metadata.`;
}

function seededCount(seed, min, max) {
  const span = Math.max(1, max - min);
  let hash = 2166136261;
  for (const char of String(seed || "")) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return min + ((hash >>> 0) % span);
}

function cleanTokenText(value, fallback) {
  const text = String(value || "")
    .replace(/\s+/g, " ")
    .trim();
  return text || fallback;
}

function parseMetadataAccount(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 70) {
    return null;
  }

  try {
    let offset = 1 + 32 + 32;
    const name = readBorshString(buffer, offset);
    offset = name.offset;
    const symbol = readBorshString(buffer, offset);
    offset = symbol.offset;
    const uri = readBorshString(buffer, offset);

    return {
      name: cleanMetadataString(name.value),
      symbol: cleanMetadataString(symbol.value),
      uri: cleanMetadataString(uri.value)
    };
  } catch (_) {
    return null;
  }
}

function readBorshString(buffer, offset) {
  if (offset + 4 > buffer.length) {
    throw new Error("metadata string is truncated");
  }

  const length = buffer.readUInt32LE(offset);
  const start = offset + 4;
  const end = start + length;
  if (length < 0 || length > 1000 || end > buffer.length) {
    throw new Error("metadata string length is invalid");
  }

  return {
    value: buffer.subarray(start, end).toString("utf8"),
    offset: end
  };
}

function cleanMetadataString(value) {
  return String(value || "")
    .replace(/\0/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

async function rpcOne(rpcURL, method, params) {
  const response = await fetchWithTimeout(rpcURL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method,
      params
    }),
    next: { revalidate: 300 }
  });
  if (!response.ok) {
    throw new Error(`RPC HTTP ${response.status}`);
  }
  const json = await response.json();
  if (json.error) {
    throw new Error(JSON.stringify(json.error));
  }
  return json.result;
}

function ipfsGatewayURL(value) {
  const raw = String(value || "").trim();
  if (!raw) {
    return "";
  }

  if (/^ipfs:\/\//i.test(raw)) {
    return `https://ipfs.io/ipfs/${raw.replace(/^ipfs:\/\//i, "").replace(/^ipfs\//i, "")}`;
  }

  if (/^ipfs\//i.test(raw)) {
    return `https://ipfs.io/${raw.replace(/^\/+/, "")}`;
  }

  return "";
}

function isAllowedIPFSHost(host) {
  return (
    host === "ipfs.io" ||
    host === "cf-ipfs.com" ||
    host === "cloudflare-ipfs.com" ||
    host === "gateway.pinata.cloud" ||
    host === "ipfs.filebase.io" ||
    host.endsWith(".ipfs.dweb.link") ||
    host.endsWith(".ipfs.cf-ipfs.com") ||
    host.endsWith(".ipfs.w3s.link") ||
    host.endsWith(".ipfs.nftstorage.link")
  );
}

function positiveInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeout(url, init) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
}
