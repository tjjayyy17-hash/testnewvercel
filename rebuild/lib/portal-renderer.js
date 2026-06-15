import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  escapeAttribute,
  escapeHTML,
  localAssetPath,
  publicOGImageURL,
  publicVoteURL,
  shortContract,
  siteOriginFromRequest
} from "./selfhost";
import { resolveToken } from "./token-resolver";

const TEMPLATE_PATH = join(process.cwd(), "data", "portal-template.html");
const OLD_CONTRACT_ID = "EhHyfjRwj2jhmSE7GW5uJfizaLcNDa5C4HWPiSqjpump";
const OLD_SHORT_CONTRACT_ID = "EhHy...pump";
const OLD_NAME = "Law Of Attraction";
const OLD_SYMBOL = "LOA";
const OLD_DISPLAY_NAME = `${OLD_NAME} (${OLD_SYMBOL})`;
const OLD_TOKEN_IMAGE =
  "https://ipfs.io/ipfs/bafybeie6h46v4n3ktlhgbcjshil5tvg7l6bqki3zqmks46cv7fyy2o4p74";
const OLD_HEADER_IMAGE = `https://static.datapi.jup.ag/images/dex-profile//${OLD_CONTRACT_ID}`;
const SILENT_AUDIO_DATA_URL =
  "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQAAAAA=";

export async function renderPortalHTML({ request, contractId }) {
  const origin = siteOriginFromRequest(request);
  const token = await resolveToken(contractId);
  const template = await loadTemplate();
  const headAssets = extractHeadAssets(template);
  const body = rewriteBody(extractVisibleBody(template), token);
  const voteURL = publicVoteURL(origin, token.contractId);
  const ogImageURL = publicOGImageURL(origin, token.contractId);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHTML(token.listingTitle)}</title>
  <link rel="icon" href="/favicon.ico">
  <link rel="preload" href="/assets/Satoshi-Variable-CFg-z2ne.woff2" as="font" type="font/woff2" crossorigin>
  ${socialMetaTags({ token, voteURL, ogImageURL })}
${headAssets}
</head>
<body>
${body}`;
}

async function loadTemplate() {
  return readFile(TEMPLATE_PATH, "utf8");
}

function extractHeadAssets(template) {
  const head = template.match(/<head\b[\s\S]*?<\/head>/i)?.[0] || "";
  return Array.from(
    head.matchAll(/<(?:style|script)\b[\s\S]*?<\/(?:style|script)>/gi),
    (match) => match[0]
  ).join("\n");
}

function extractVisibleBody(template) {
  const start = template.indexOf('<div id="vanta-bg"');
  if (start === -1) {
    throw new Error("portal template is missing the visible vote body");
  }
  return template.slice(start);
}

function rewriteBody(body, token) {
  const tokenImage = localAssetPath(token.image);
  const shortId = shortContract(token.contractId);
  const displayName = `${token.name} (${token.symbol})`;
  const totalVotes = token.yesVotes + token.noVotes;
  const description = token.description || "";

  let html = body;

  html = replaceAll(html, OLD_TOKEN_IMAGE, escapeAttribute(tokenImage));
  html = replaceAll(html, OLD_HEADER_IMAGE, escapeAttribute(tokenImage));
  html = replaceAll(html, OLD_DISPLAY_NAME, escapeAttribute(displayName));
  html = replaceAll(html, OLD_NAME, escapeAttribute(token.name));
  html = replaceAll(html, OLD_CONTRACT_ID, escapeAttribute(token.contractId));
  html = replaceAll(html, OLD_SHORT_CONTRACT_ID, escapeAttribute(shortId));
  html = html.replace(/https:\/\/static\.datapi\.jup\.ag\/images\/dex-profile\/\/[A-Za-z0-9._:-]+/g, escapeAttribute(tokenImage));

  html = html.replace(
    /(<strong id="total-votes">)\s*366\s*(<\/strong>)/,
    `$1${totalVotes}$2`
  );
  html = html.replace(
    /(<strong id="yes-votes-stat">)\s*212\s*(<\/strong>)/,
    `$1${token.yesVotes}$2`
  );
  html = html.replace(
    /(<strong id="no-votes-stat">)\s*154\s*(<\/strong>)/,
    `$1${token.noVotes}$2`
  );
  html = html.replace(
    /(<span id="yes-votes-inline">)\s*212\s*(<\/span>)/,
    `$1${token.yesVotes}$2`
  );
  html = html.replace(
    /(<span id="no-votes-inline">)\s*154\s*(<\/span>)/,
    `$1${token.noVotes}$2`
  );
  html = html.replace(
    /<template id="token-description-template">[\s\S]*?<\/template>/,
    `<template id="token-description-template">${escapeHTML(description)}</template>`
  );
  html = html.replace(
    /initialYesVotes:\s*'212'/,
    `initialYesVotes: '${token.yesVotes}'`
  );
  html = html.replace(
    /initialNoVotes:\s*'154'/,
    `initialNoVotes: '${token.noVotes}'`
  );
  html = html.replace(/\b26 XP\b/g, `${token.xp} XP`);
  html = html.replace(
    /NO votes help balance community feedback\. First-time voters may still be eligible for <span class="yes"><strong>26 XP<\/strong><\/span>\./,
    `NO votes help balance community feedback. First-time voters may still be eligible for <span class="yes"><strong>${token.xp} XP</strong></span>.`
  );
  html = html.replace(
    /const fallbackState = \{[\s\S]*?\n      \};/,
    fallbackStateScript(token)
  );
  html = html.replace(
    /(<div class="activity-list" id="activity-list">)[\s\S]*?(\n\s*<\/div>\n\s*<\/div>\n\s*<\/div>\n\s*\n\s*<div class="page-column right-column">)/,
    `$1\n${activityRows(token)}$2`
  );
  html = html.replace(
    "https://cdnjs.cloudflare.com/ajax/libs/p5.js/1.1.9/p5.min.js",
    "/assets/vendor/p5.min.js"
  );
  html = html.replace(
    "https://cdn.jsdelivr.net/npm/vanta@latest/dist/vanta.topology.min.js",
    "/assets/vendor/vanta.topology.min.js"
  );
  html = replaceAll(html, "/assets/alert.mp3", SILENT_AUDIO_DATA_URL);

  return html;
}
function socialMetaTags({ token, voteURL, ogImageURL }) {
  const title = token.title;
  const description = truncate(token.description, 210);
  const imageAlt = `${token.name} (${token.symbol}) | Moonshot`;
  const domain = new URL(voteURL).host;

  return [
    `<meta property="og:type" content="website">`,
    `<meta property="og:title" content="${escapeAttribute(title)}">`,
    `<meta property="og:description" content="${escapeAttribute(description)}">`,
    `<meta property="og:url" content="${escapeAttribute(voteURL)}">`,
    `<meta property="og:site_name" content="Moonshot">`,
    `<meta property="og:image" content="${escapeAttribute(ogImageURL)}">`,
    `<meta property="og:image:secure_url" content="${escapeAttribute(ogImageURL)}">`,
    `<meta property="og:image:type" content="image/png">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="${escapeAttribute(imageAlt)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${escapeAttribute(title)}">`,
    `<meta name="twitter:description" content="${escapeAttribute(description)}">`,
    `<meta name="twitter:url" content="${escapeAttribute(voteURL)}">`,
    `<meta name="twitter:domain" content="${escapeAttribute(domain)}">`,
    `<meta name="twitter:image" content="${escapeAttribute(ogImageURL)}">`,
    `<meta name="twitter:image:alt" content="${escapeAttribute(imageAlt)}">`
  ].join("\n  ");
}

function fallbackStateScript(token) {
  return `const fallbackState = {
        yesVotes: ${Math.max(0, Number.parseInt(token.yesVotes, 10) || 0)},
        noVotes: ${Math.max(0, Number.parseInt(token.noVotes, 10) || 0)},
        activities: [
${token.activities.map(activityScriptRow).join(",\n")}
        ]
      };`;
}

function activityScriptRow(activity) {
  return `          { kind: ${JSON.stringify(activity.vote === "NO" ? "no" : "yes")}, walletLabel: ${JSON.stringify(activity.wallet)}, createdAt: Date.now() + ${Number(activity.createdAt) || 0} }`;
}

function activityRows(token) {
  return token.activities
    .slice(0, 4)
    .map((activity) => {
      const isNo = activity.vote === "NO";
      return `          <div class="activity" data-created-at="${Number(activity.createdAt) || 0}"><span class="dot ${isNo ? "no-dot" : ""}"></span><span>${escapeHTML(activity.wallet)} voted ${isNo ? "NO" : "YES"}</span><time>just now</time></div>`;
    })
    .join("\n");
}

function truncate(value, maxLength) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (text.length <= maxLength) {
    return text;
  }
  return `${text.slice(0, Math.max(0, maxLength - 1)).trim()}...`;
}

function replaceAll(value, search, replacement) {
  return String(value).split(search).join(replacement);
}
