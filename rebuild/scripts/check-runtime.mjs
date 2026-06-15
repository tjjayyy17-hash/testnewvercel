import { spawn } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const base = normalizeBase(process.env.BASE_URL || process.argv[2] || "http://localhost:3000");
const contractId = process.env.CONTRACT_ID || "EhHyfjRwj2jhmSE7GW5uJfizaLcNDa5C4HWPiSqjpump";
const chromePath = process.env.CHROME_PATH || defaultChromePath();
const artifactsDir = join(process.cwd(), "runtime-artifacts");
const voteURL = new URL(`/vote/${encodeURIComponent(contractId)}`, base);

async function main() {
  await mkdir(artifactsDir, { recursive: true });

  const token = await checkTokenAPI();
  const embed = await checkEmbed(token);
  const chrome = await launchChrome();

  try {
    const page = await connectToPage(chrome.port);
    await page.send("Page.enable");
    await page.send("Runtime.enable");
    await page.send("Log.enable").catch(() => null);

    const runtimeErrors = [];
    page.on("Runtime.exceptionThrown", (event) => {
      runtimeErrors.push(event?.exceptionDetails?.text || "runtime exception");
    });
    page.on("Log.entryAdded", (event) => {
      const entry = event?.entry;
      if (entry?.level === "error") {
        runtimeErrors.push(entry.text || "browser log error");
      }
    });

    await page.send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 1200,
      deviceScaleFactor: 1,
      mobile: false
    });
    await page.send("Page.navigate", { url: voteURL.toString() });
    await waitForEval(page, "document.readyState === 'complete'", 15000);
    await waitForEval(page, "Boolean(document.querySelector('[data-open-modal=\"yes\"]') && document.querySelector('#total-votes') && document.querySelector('.js-token-image')?.complete)", 15000);
    await screenshot(page, "01-page-loaded.png");

    const initial = await evaluateJSON(page, `(() => {
      const tokenImages = Array.from(document.querySelectorAll('.js-token-image')).map((img) => ({
        src: img.currentSrc || img.src || '',
        dataTokenImageURL: img.dataset.tokenImageUrl || '',
        loaded: Boolean(img.naturalWidth)
      }));
      return {
        title: document.title,
        totalVotes: document.querySelector('#total-votes')?.textContent?.trim(),
        yesVotes: Number((document.querySelector('#yes-votes-stat')?.textContent || '0').replace(/,/g, '')),
        tokenName: document.querySelector('.token-name')?.textContent?.replace(/\\s+/g, ' ').trim() || '',
        tokenImages,
        hasVantaTarget: Boolean(document.querySelector('#vanta-bg'))
      };
    })()`);

    assert(initial.title.includes("Listing Vote"), `unexpected page title: ${initial.title}`);
    assert(initial.tokenName.includes(token.symbol), `page token name does not include ${token.symbol}: ${initial.tokenName}`);
    assert(initial.tokenImages.length > 0, "page did not render token images");
    assert(initial.tokenImages.every((image) => image.loaded), "one or more token images did not load");
    assert(
      initial.tokenImages.every((image) => image.dataTokenImageURL === token.image),
      `page token image data URL does not match token API image ${token.image}: ${JSON.stringify(initial.tokenImages)}`
    );
    assert(
      initial.tokenImages.every((image) => image.src === absoluteURL(token.image)),
      `page token image src does not match token API image ${token.image}: ${JSON.stringify(initial.tokenImages)}`
    );
    assert(initial.hasVantaTarget, "Vanta background target is missing");

    await page.send("Runtime.evaluate", {
      expression: `document.querySelector('[data-open-modal="yes"]').click(); true`,
      awaitPromise: false
    });
    await waitForEval(page, "document.querySelector('#modal-yes')?.classList.contains('is-open')", 5000);
    await screenshot(page, "02-confirm-yes-modal.png");

    const confirmModal = await evaluateJSON(page, `({
      isOpen: document.querySelector('#modal-yes')?.classList.contains('is-open'),
      title: document.querySelector('#modal-yes-title')?.textContent?.replace(/\\s+/g, ' ').trim(),
      confirmText: document.querySelector('[data-confirm-vote="yes"]')?.textContent?.replace(/\\s+/g, ' ').trim()
    })`);

    assert(confirmModal.isOpen, "YES confirmation modal did not open");
    assert(/Confirm your YES vote/i.test(confirmModal.title || ""), `unexpected YES modal title: ${confirmModal.title}`);
    assert(/Confirm YES vote/i.test(confirmModal.confirmText || ""), `unexpected YES button text: ${confirmModal.confirmText}`);

    const preConfirmYesVotes = await evaluateJSON(
      page,
      `Number((document.querySelector('#yes-votes-stat')?.textContent || '0').replace(/,/g, ''))`
    );

    await page.send("Runtime.evaluate", {
      expression: `document.querySelector('[data-confirm-vote="yes"]').click(); true`,
      awaitPromise: false
    });
    await waitForEval(page, "!document.querySelector('#modal-yes')?.classList.contains('is-open')", 5000);
    await waitForEval(page, `Number((document.querySelector('#yes-votes-stat')?.textContent || '0').replace(/,/g, '')) >= ${preConfirmYesVotes + 1}`, 5000);
    await waitForEval(
      page,
      `Array.from(document.querySelectorAll('#activity-list .activity span:last-of-type')).some((node) => /You voted YES/i.test(node.textContent || ''))`,
      5000
    );
    await sleep(800);
    await screenshot(page, "03-yes-vote-recorded.png");

    const voteState = await evaluateJSON(page, `(() => {
      return {
        frameExists: Boolean(document.querySelector('#moonshot-frame-modal')),
        confirmClosed: !document.querySelector('#modal-yes')?.classList.contains('is-open'),
        yesVotes: Number((document.querySelector('#yes-votes-stat')?.textContent || '0').replace(/,/g, '')),
        activityTexts: Array.from(document.querySelectorAll('#activity-list .activity span:last-of-type')).map((node) =>
          node.textContent?.replace(/\\s+/g, ' ').trim() || ''
        )
      };
    })()`);

    assert(!voteState.frameExists, "legacy frame modal still mounted");
    assert(voteState.confirmClosed, "YES confirmation modal stayed open after confirmation");
    assert(voteState.yesVotes >= preConfirmYesVotes + 1, `YES vote count did not increment: ${voteState.yesVotes}`);
    assert(
      voteState.activityTexts.some((text) => /You voted YES/i.test(text)),
      `manual YES activity was not recorded: ${JSON.stringify(voteState.activityTexts)}`
    );
    assert(runtimeErrors.length === 0, `browser runtime errors: ${runtimeErrors.join(" | ")}`);

    console.log("Runtime checks passed");
    console.log(`Vote page: ${voteURL}`);
    console.log(`Twitter/X image: ${embed.imageURL}`);
    console.log(`OG PNG: ${embed.width}x${embed.height}, ${embed.bytes} bytes`);
    console.log(`Initial YES votes: ${initial.yesVotes}`);
    console.log(`Recorded YES votes: ${voteState.yesVotes}`);
    console.log(`Screenshots: ${artifactsDir}`);
  } finally {
    await chrome.close();
  }
}

async function checkTokenAPI() {
  const tokenURL = new URL("/api/tokens", base);
  tokenURL.searchParams.set("ca", contractId);

  const response = await fetch(tokenURL, {
    headers: {
      accept: "application/json"
    }
  });
  assert(response.ok, `token API failed: HTTP ${response.status}`);

  const token = await response.json();
  assert(token.contractId === contractId, `token API returned wrong contract: ${token.contractId}`);
  assert(token.image, "token API returned no image");
  assert(token.symbol, "token API returned no symbol");
  return token;
}

async function checkEmbed(token) {
  const response = await fetch(voteURL, {
    headers: {
      "user-agent": "Twitterbot/1.0",
      accept: "text/html"
    }
  });
  assert(response.ok, `vote page failed for Twitterbot: HTTP ${response.status}`);
  const html = await response.text();
  assert(readMetaContent(html, "twitter:card") === "summary_large_image", "twitter:card is not summary_large_image");
  assert(readMetaContent(html, "twitter:title"), "missing twitter:title");
  assert(readMetaContent(html, "og:title"), "missing og:title");
  const imageURL = decodeEntities(readMetaContent(html, "twitter:image") || readMetaContent(html, "og:image"));
  assert(imageURL, "missing twitter:image/og:image");
  const image = new URL(imageURL);
  assert(image.origin === base.origin, `embed image is not same-origin: ${imageURL}`);
  assert(image.pathname === "/api/og", `embed image does not point to /api/og: ${imageURL}`);
  assert(image.searchParams.get("ca") === token.contractId, `embed image uses wrong contract id: ${imageURL}`);

  const imageResponse = await fetch(imageURL, {
    headers: { accept: "image/png,image/*" }
  });
  assert(imageResponse.ok, `OG image failed: HTTP ${imageResponse.status}`);
  assert(
    imageResponse.headers.get("x-moonshot-contract-id") === token.contractId,
    `OG response contract mismatch: ${imageResponse.headers.get("x-moonshot-contract-id")}`
  );
  assert(
    imageResponse.headers.get("x-moonshot-token-image") === token.image,
    `OG response token image mismatch: ${imageResponse.headers.get("x-moonshot-token-image")} !== ${token.image}`
  );
  assert((imageResponse.headers.get("content-type") || "").includes("image/png"), "OG image is not image/png");
  const bytes = Buffer.from(await imageResponse.arrayBuffer());
  assert(bytes.length > 5000, `OG PNG too small: ${bytes.length}`);
  assert(bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47, "OG image is not a PNG");
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  assert(width === 1200 && height === 630, `OG dimensions are ${width}x${height}, expected 1200x630`);

  return {
    imageURL,
    bytes: bytes.length,
    width,
    height
  };
}

function absoluteURL(path) {
  if (String(path || "").startsWith("data:")) {
    return path;
  }
  return new URL(path, base).toString();
}

async function launchChrome() {
  const port = 9222 + Math.floor(Math.random() * 1200);
  const userDataDir = await mkdtemp(join(tmpdir(), "moonshot-runtime-"));
  const child = spawn(chromePath, [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    "about:blank"
  ], {
    stdio: "ignore",
    windowsHide: true
  });

  child.once("exit", (code) => {
    if (code && code !== 0) {
      console.error(`Chrome exited with code ${code}`);
    }
  });

  await waitForHTTP(`http://127.0.0.1:${port}/json/version`, 10000);

  return {
    port,
    async close() {
      child.kill("SIGKILL");
      await rm(userDataDir, { recursive: true, force: true }).catch(() => null);
    }
  };
}

async function connectToPage(port) {
  const targets = await fetchJSON(`http://127.0.0.1:${port}/json/list`);
  const target = targets.find((item) => item.type === "page" && item.webSocketDebuggerUrl);
  assert(target, "Chrome did not expose a page target");
  return new CDPClient(target.webSocketDebuggerUrl);
}

class CDPClient {
  constructor(url) {
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.socket = new WebSocket(url);
    this.ready = new Promise((resolve, reject) => {
      this.socket.addEventListener("open", resolve, { once: true });
      this.socket.addEventListener("error", reject, { once: true });
    });
    this.socket.addEventListener("message", (event) => this.receive(event.data));
  }

  on(method, listener) {
    const list = this.listeners.get(method) || [];
    list.push(listener);
    this.listeners.set(method, list);
  }

  async send(method, params = {}) {
    await this.ready;
    const id = this.nextId++;
    const promise = new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
    this.socket.send(JSON.stringify({ id, method, params }));
    return promise;
  }

  receive(raw) {
    const message = JSON.parse(String(raw));
    if (message.id) {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.error) {
        pending.reject(new Error(message.error.message || "CDP command failed"));
      } else {
        pending.resolve(message.result || {});
      }
      return;
    }
    const listeners = this.listeners.get(message.method) || [];
    for (const listener of listeners) {
      listener(message.params || {});
    }
  }
}

async function screenshot(page, name) {
  const result = await page.send("Page.captureScreenshot", {
    format: "png",
    fromSurface: true
  });
  await writeFile(join(artifactsDir, name), Buffer.from(result.data, "base64"));
}

async function waitForEval(page, expression, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const result = await page.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true
    });
    if (result?.result?.value) return;
    await sleep(120);
  }
  throw new Error(`Timed out waiting for expression: ${expression}`);
}

async function evaluateJSON(page, expression) {
  const result = await page.send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text || "Runtime.evaluate exception");
  }
  return result.result.value;
}

async function waitForHTTP(url, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch (_) {}
    await sleep(120);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function fetchJSON(url) {
  const response = await fetch(url);
  assert(response.ok, `failed to fetch ${url}: HTTP ${response.status}`);
  return response.json();
}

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

function defaultChromePath() {
  if (process.platform === "win32") {
    return "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
  }
  if (process.platform === "darwin") {
    return "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  }
  return "google-chrome";
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

await main();
