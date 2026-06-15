import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import {
  cleanContractId,
  localAssetPath
} from "../../../lib/selfhost";
import { fetchAllowedImage, resolveToken } from "../../../lib/token-resolver";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const SIZE = {
  width: 1200,
  height: 630
};
const PORTAL_TEMPLATE_PATH = join(process.cwd(), "data", "portal-template.html");

let logoDataURLPromise;

export async function GET(request) {
  const incoming = new URL(request.url);
  const contractId =
    cleanContractId(incoming.searchParams.get("ca")) ||
    cleanContractId(incoming.searchParams.get("contract_id")) ||
    cleanContractId(incoming.searchParams.get("contract")) ||
    cleanContractId(incoming.searchParams.get("id"));

  if (!contractId) {
    return new Response("Missing contract id. Use /api/og?ca=<contract_id>.", { status: 400 });
  }

  const token = await resolveToken(contractId);
  const selectedTokenImage = localAssetPath(token.image);
  const [tokenImage, logoDataURL] = await Promise.all([
    imageDataURL(token),
    moonshotLogoDataURL()
  ]);

  return new ImageResponse(<OGCard token={token} tokenImage={tokenImage} logoDataURL={logoDataURL} />, {
    ...SIZE,
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, s-maxage=600, stale-while-revalidate=3600",
      "X-Moonshot-Contract-Id": token.contractId,
      "X-Moonshot-Token-Image": selectedTokenImage
    }
  });
}

function OGCard({ token, tokenImage, logoDataURL }) {
  const footerName = token.name.length > 30 ? token.symbol : token.name;

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        position: "relative",
        overflow: "hidden",
        background: "#09031f",
        color: "white",
        fontFamily: "Arial, Helvetica, sans-serif"
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          backgroundImage:
            "linear-gradient(rgba(133,76,255,.18) 1px, transparent 1px), linear-gradient(90deg, rgba(133,76,255,.18) 1px, transparent 1px)",
          backgroundSize: "150px 150px",
          opacity: 0.82
        }}
      />
      <div
        style={{
          position: "absolute",
          left: 34,
          top: 79,
          width: 492,
          height: 492,
          borderRadius: 999,
          display: "flex",
          background:
            "radial-gradient(circle, rgba(139,92,246,.72) 0%, rgba(139,92,246,.22) 45%, rgba(139,92,246,0) 72%)"
        }}
      />
      <div
        style={{
          position: "absolute",
          left: 103,
          top: 139,
          width: 352,
          height: 352,
          borderRadius: 999,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "transparent",
          boxShadow: "0 0 0 7px #8b4dff, 0 0 42px rgba(139,77,255,.72)"
        }}
      >
        <img
          src={tokenImage}
          alt=""
          style={{
            width: 321,
            height: 321,
            objectFit: "cover",
            borderRadius: 999
          }}
        />
      </div>
      <div
        style={{
          position: "absolute",
          left: 510,
          top: 136,
          width: 625,
          display: "flex",
          flexDirection: "column"
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            width: 322,
            height: 57
          }}
        >
          <img
            src={logoDataURL}
            alt=""
            style={{
              width: 322,
              height: 57,
              objectFit: "contain"
            }}
          />
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            marginTop: 24,
            fontSize: 61,
            lineHeight: 1.05,
            fontWeight: 900
          }}
        >
          <div style={{ display: "flex", whiteSpace: "nowrap" }}>
            <span style={{ color: "#f59e0b" }}>Vote</span>
            <span>&nbsp;for your&nbsp;</span>
            <span style={{ color: "#f59e0b" }}>token</span>
          </div>
          <div style={{ display: "flex", whiteSpace: "nowrap" }}>
            <span>to get&nbsp;</span>
            <span style={{ color: "#f59e0b" }}>listed!</span>
          </div>
        </div>
        <div
          style={{
            marginTop: 17,
            color: "#b8a8e6",
            fontSize: 22,
            fontWeight: 900,
            lineHeight: 1.4,
            maxWidth: 620
          }}
        >
          Your vote could be the reason why it goes to the moon!
        </div>
        <div
          style={{
            width: 255,
            height: 64,
            marginTop: 27,
            borderRadius: 13,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#271400",
            background: "linear-gradient(180deg, #ffc647 0%, #f6a20d 54%, #ee8500 100%)",
            border: "3px solid #ffca43",
            boxShadow: "0 0 31px rgba(245,158,11,.58)",
            fontSize: 23,
            fontWeight: 900
          }}
        >
          VOTE NOW
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          right: 58,
          bottom: 44,
          display: "flex",
          color: "rgba(255,255,255,.52)",
          fontSize: 19,
          maxWidth: 470,
          overflow: "hidden",
          whiteSpace: "nowrap",
          textOverflow: "ellipsis"
        }}
      >
        {`Vote ${footerName} to list on Moonshot`}
      </div>
    </div>
  );
}

async function imageDataURL(token) {
  const fallback = "/tokens/default/logo.svg";
  const selected = localAssetPath(token.image, fallback);

  if (!selected.startsWith("/api/")) {
    try {
      const filePath = publicFilePath(selected);
      const body = await readFile(filePath);
      return `data:${mimeForPath(filePath)};base64,${body.toString("base64")}`;
    } catch (_) {
      // Fall back below.
    }
  }

  if (token.remoteImage) {
    const remote = await fetchAllowedImage(token.remoteImage).catch(() => null);
    if (remote) {
      return `data:${remote.contentType};base64,${Buffer.from(remote.body).toString("base64")}`;
    }
  }

  const filePath = publicFilePath(fallback);
  const body = await readFile(filePath);
  return `data:image/svg+xml;base64,${body.toString("base64")}`;
}

async function moonshotLogoDataURL() {
  logoDataURLPromise ||= readFile(PORTAL_TEMPLATE_PATH, "utf8")
    .then((html) => html.match(/<svg id="header-image"[\s\S]*?<\/svg>/i)?.[0] || "")
    .then((svg) => {
      const selected = svg || fallbackMoonshotLogoSVG();
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(selected)}`;
    })
    .catch(() => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(fallbackMoonshotLogoSVG())}`);

  return logoDataURLPromise;
}

function publicFilePath(assetPath) {
  const clean = String(assetPath || "")
    .split(/[?#]/)[0]
    .replace(/^\/+/, "");
  return join(process.cwd(), "public", clean);
}

function mimeForPath(filePath) {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  return "image/png";
}

function fallbackMoonshotLogoSVG() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="322" height="57" viewBox="0 0 322 57"><text x="0" y="44" fill="#f3f2f8" font-family="serif" font-size="52" font-weight="900">moonshot</text><circle cx="242" cy="30" r="14" fill="#ff67ff"/></svg>`;
}
