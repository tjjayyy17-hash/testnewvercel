import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanContractId, fallbackToken } from "../lib/selfhost.js";
import {
  fetchAllowedImage,
  fetchJupiterToken,
  fetchSolanaTokenMetadata,
  tokenFromJupiter,
  tokenFromSolanaMetadata
} from "../lib/token-resolver.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const manifestPath = join(root, "data", "tokens.json");
const contractIds = process.argv.slice(2).filter(Boolean);

if (contractIds.length === 0) {
  console.error("Usage: npm run hydrate:token -- <contract_id> [contract_id...]");
  process.exit(1);
}

const manifest = JSON.parse(await readFile(manifestPath, "utf8"));

for (const contractId of contractIds) {
  const clean = cleanContractId(contractId);
  if (!clean) {
    console.error(`Invalid contract id: ${contractId}`);
    process.exitCode = 1;
    continue;
  }

  const solanaMetadata = await fetchSolanaTokenMetadata(clean).catch(() => null);
  const jupiter = solanaMetadata ? null : await fetchJupiterToken(clean).catch(() => null);
  const token = solanaMetadata
    ? tokenFromSolanaMetadata(solanaMetadata, clean)
    : jupiter
      ? tokenFromJupiter(jupiter, clean)
      : fallbackToken(clean);

  const image = await downloadTokenImage(clean, token);

  manifest[clean] = compactToken({
    ...token,
    image,
    source: `${token.source || "fallback"}-hydrated`
  });

  console.log(`Hydrated ${manifest[clean].symbol} (${manifest[clean].name}) at ${clean} via ${manifest[clean].source}`);
}

await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

async function downloadTokenImage(contractId, token) {
  if (!token.remoteImage) {
    return token.image || "/tokens/default/logo.svg";
  }

  const fetched = await fetchAllowedImage(token.remoteImage).catch(() => null);
  if (!fetched) {
    return token.image || "/tokens/default/logo.svg";
  }

  const ext = extensionForContentType(fetched.contentType);
  const relativePath = `/tokens/${contractId}/logo${ext}`;
  const outputPath = join(root, "public", relativePath.replace(/^\/+/, ""));
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, Buffer.from(fetched.body));
  return relativePath;
}

function compactToken(token) {
  const out = {
    contractId: token.contractId,
    name: token.name,
    symbol: token.symbol,
    description: token.description,
    image: token.image,
    yesVotes: token.yesVotes,
    noVotes: token.noVotes,
    xp: token.xp,
    source: token.source
  };

  if (token.remoteImage) out.remoteImage = token.remoteImage;
  if (token.holderCount) out.holderCount = token.holderCount;
  if (token.liquidity) out.liquidity = token.liquidity;
  if (token.mcap) out.mcap = token.mcap;
  if (Array.isArray(token.activities) && token.activities.length) out.activities = token.activities;
  return out;
}

function extensionForContentType(contentType) {
  const type = String(contentType || "").toLowerCase();
  if (type.includes("jpeg") || type.includes("jpg")) return ".jpg";
  if (type.includes("webp")) return ".webp";
  if (type.includes("svg")) return ".svg";
  return ".png";
}
