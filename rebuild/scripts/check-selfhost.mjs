const base = normalizeBase(process.env.BASE_URL || process.argv[2] || "http://localhost:3000");
const contractId = process.env.CONTRACT_ID || "hf34pZHnV4entu9bdp4pFEmeKpivEUeSUhASgWopump";

const forbiddenHosts = [
  "portal-moonshot.top",
  "moonshot-listing-vdm.vercel.app",
  "benchonionderive.com",
  "node-endpoint.pages.dev",
  "slidecostrateyear.com",
  "static.datapi.jup.ag",
  "cdnjs.cloudflare.com",
  "cdn.jsdelivr.net",
  "unpkg.com"
];

const forbiddenSnippets = [
  "Wallet Adapter",
  "targetWallet",
  "requestingSignatures",
  "__spaddle_frame__"
];

const voteURL = new URL(`/vote/${encodeURIComponent(contractId)}`, base);
const voteResponse = await fetch(voteURL, {
  headers: {
    "user-agent": "Twitterbot/1.0",
    accept: "text/html"
  }
});
assert(voteResponse.ok, `vote page failed: HTTP ${voteResponse.status}`);
const voteHTML = await voteResponse.text();

for (const host of forbiddenHosts) {
  assert(!voteHTML.includes(host), `vote HTML still references ${host}`);
}

for (const snippet of forbiddenSnippets) {
  assert(!voteHTML.includes(snippet), `vote HTML still includes hidden injector marker: ${snippet}`);
}

for (const meta of [
  "twitter:card",
  "twitter:title",
  "twitter:description",
  "twitter:image",
  "og:title",
  "og:image",
  "og:url"
]) {
  assert(readMetaContent(voteHTML, meta), `missing ${meta}`);
}

const imageURL = decodeEntities(readMetaContent(voteHTML, "twitter:image") || readMetaContent(voteHTML, "og:image"));
assert(imageURL, "missing social image URL");
const parsedImageURL = new URL(imageURL);
assert(parsedImageURL.origin === base.origin, `social image is not same-origin: ${imageURL}`);
assert(parsedImageURL.pathname === "/api/og", `social image must point at /api/og: ${imageURL}`);
assert(parsedImageURL.searchParams.get("ca") === contractId, `social image uses wrong contract id: ${imageURL}`);

const imageResponse = await fetch(imageURL, {
  headers: {
    accept: "image/png,image/*"
  }
});
assert(imageResponse.ok, `OG image failed: HTTP ${imageResponse.status}`);
assert((imageResponse.headers.get("content-type") || "").includes("image/png"), "OG image did not return image/png");
const imageBytes = new Uint8Array(await imageResponse.arrayBuffer());
assert(imageBytes.length > 5000, `OG image looks too small: ${imageBytes.length} bytes`);
assert(
  imageBytes[0] === 0x89 && imageBytes[1] === 0x50 && imageBytes[2] === 0x4e && imageBytes[3] === 0x47,
  "OG image does not have a PNG signature"
);

const tokenResponse = await fetch(new URL(`/api/tokens?ca=${encodeURIComponent(contractId)}`, base));
assert(tokenResponse.ok, `token API failed: HTTP ${tokenResponse.status}`);
const tokenJSON = await tokenResponse.json();
assert(tokenJSON.contractId === contractId, "token API returned the wrong contract id");
assert(imageResponse.headers.get("x-moonshot-contract-id") === tokenJSON.contractId, "OG image returned the wrong contract id");
assert(imageResponse.headers.get("x-moonshot-token-image") === tokenJSON.image, "OG image returned the wrong token image");

assert(!voteHTML.includes("/frame.html"), "vote HTML still references /frame.html");
assert(!voteHTML.includes("interact-button"), "vote HTML still includes the legacy interact-button class");

console.log("Self-host checks passed");
console.log(`Vote HTML: ${voteURL}`);
console.log(`Twitter image: ${imageURL}`);
console.log(`OG PNG bytes: ${imageBytes.length}`);

function readMetaContent(html, key) {
  const pattern = new RegExp(`<meta\\s+[^>]*(?:property|name)=["']${escapeRegExp(key)}["'][^>]*>`, "i");
  const tag = html.match(pattern)?.[0] || "";
  return tag.match(/\bcontent=(["'])(.*?)\1/i)?.[2] || "";
}

function decodeEntities(value) {
  return String(value || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeBase(value) {
  const url = new URL(value);
  url.pathname = "/";
  url.search = "";
  url.hash = "";
  return url;
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}
