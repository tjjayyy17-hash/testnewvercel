import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const tokenManifest = require("../data/tokens.json");

export const SAMPLE_CONTRACT_ID = "hf34pZHnV4entu9bdp4pFEmeKpivEUeSUhASgWopump";

const CONTRACT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/;

export function cleanContractId(value) {
  let contractId = String(value || "").trim();
  try {
    contractId = decodeURIComponent(contractId);
  } catch (_) {
    return "";
  }
  return CONTRACT_ID_PATTERN.test(contractId) ? contractId : "";
}

export function getToken(contractId) {
  const clean = cleanContractId(contractId);
  const configured = tokenManifest[clean];
  if (configured) {
    return normalizeToken(configured);
  }
  return fallbackToken(clean);
}

export function hasConfiguredToken(contractId) {
  return Boolean(tokenManifest[cleanContractId(contractId)]);
}

export function normalizeToken(token) {
  const contractId = cleanContractId(token.contractId);
  const name = String(token.name || "Moonshot Token").trim();
  const symbol = String(token.symbol || "MOON").trim().toUpperCase();
  const yesVotes = positiveInt(token.yesVotes, 420);
  const noVotes = positiveInt(token.noVotes, 111);
  return {
    contractId,
    name,
    symbol,
    title: `${name} (${symbol}) | Moonshot`,
    listingTitle: `${name} Listing Vote`,
    description: String(token.description || "Share whether this token should move forward for review.").trim(),
    image: String(token.image || "/tokens/default/logo.svg").trim(),
    remoteImage: String(token.remoteImage || "").trim(),
    yesVotes,
    noVotes,
    totalVotes: yesVotes + noVotes,
    xp: positiveInt(token.xp, 26),
    holderCount: positiveInt(token.holderCount, 0),
    liquidity: Number.isFinite(Number(token.liquidity)) ? Number(token.liquidity) : 0,
    mcap: Number.isFinite(Number(token.mcap)) ? Number(token.mcap) : 0,
    source: String(token.source || "local").trim(),
    activities: normalizeActivities(token.activities, contractId)
  };
}

export function fallbackToken(contractId) {
  const seed = hashString(contractId || "moonshot");
  const yesVotes = 260 + (seed % 520);
  const noVotes = 80 + ((seed >>> 4) % 220);
  return normalizeToken({
    contractId,
    name: "Moonshot Token",
    symbol: "MOON",
    description: "Share whether this token should move forward for review. Your vote helps prioritize the listing queue.",
    image: "/tokens/default/logo.svg",
    yesVotes,
    noVotes,
    xp: 26,
    activities: defaultActivities(seed)
  });
}

export function shortContract(contractId) {
  const clean = cleanContractId(contractId);
  if (clean.length <= 14) {
    return clean;
  }
  return `${clean.slice(0, 6)}...${clean.slice(-6)}`;
}

export function votePercent(token) {
  const total = Math.max(1, token.yesVotes + token.noVotes);
  return Math.round((token.yesVotes / total) * 1000) / 10;
}

export function percentLeft(token) {
  return Math.max(0, Math.round((100 - votePercent(token)) * 10) / 10);
}

export function siteOriginFromRequest(request) {
  const headers = request?.headers;
  const host = firstHeaderValue(headers?.get("x-forwarded-host") || headers?.get("host"));
  if (!host) {
    return "http://localhost:3000";
  }
  const proto = firstHeaderValue(headers?.get("x-forwarded-proto")) || (host.includes("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export function publicVoteURL(origin, contractId) {
  return new URL(`/vote/${encodeURIComponent(contractId)}`, origin).toString();
}

export function publicOGImageURL(origin, contractId) {
  const url = new URL("/api/og", origin);
  url.searchParams.set("ca", contractId);
  url.searchParams.set("v", "selfhost");
  return url.toString();
}

export function assetURL(origin, path) {
  return new URL(path || "/tokens/default/logo.svg", origin).toString();
}

export function localAssetPath(path, fallback = "/tokens/default/logo.svg") {
  const value = String(path || "").trim();
  if (value.startsWith("data:image/")) {
    return value;
  }
  if (!value.startsWith("/") || value.startsWith("//")) {
    return fallback;
  }
  const pathname = value.split(/[?#]/)[0];
  if (pathname.includes("..") || /[\x00-\x1f]/.test(pathname)) {
    return fallback;
  }
  return value;
}

export function escapeHTML(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function escapeAttribute(value) {
  return escapeHTML(value).replace(/"/g, "&quot;");
}

function normalizeActivities(activities, contractId) {
  const fallback = defaultActivities(hashString(contractId || "moonshot"));
  const list = Array.isArray(activities) && activities.length ? activities : fallback;
  return list.slice(0, 8).map((activity, index) => ({
    wallet: String(activity.wallet || fallback[index % fallback.length].wallet).trim(),
    vote: String(activity.vote || (index % 3 === 1 ? "NO" : "YES")).trim().toUpperCase() === "NO" ? "NO" : "YES",
    createdAt: Number.isFinite(Number(activity.createdAt)) ? Number(activity.createdAt) : -index * 60000
  }));
}

function defaultActivities(seed) {
  const labels = [
    `${walletPart(seed, 0)}...${walletPart(seed, 1)}`,
    `${walletPart(seed, 2)}...${walletPart(seed, 3)}`,
    `${walletPart(seed, 4)}...${walletPart(seed, 5)}`,
    `${walletPart(seed, 6)}...${walletPart(seed, 7)}`,
    `${walletPart(seed, 8)}...${walletPart(seed, 9)}`
  ];
  return labels.map((wallet, index) => ({
    wallet,
    vote: index === 1 || index === 3 ? "NO" : "YES",
    createdAt: index < 2 ? 0 : -index * 90000
  }));
}

function walletPart(seed, index) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz123456789";
  let out = "";
  let value = (seed + index * 2654435761) >>> 0;
  for (let i = 0; i < 4; i += 1) {
    out += chars[value % chars.length];
    value = Math.imul(value ^ (value >>> 7), 2246822519) >>> 0;
  }
  return out;
}

function hashString(input) {
  let hash = 2166136261;
  for (const char of String(input || "")) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function positiveInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function firstHeaderValue(value) {
  return String(value || "").split(",")[0].trim();
}
