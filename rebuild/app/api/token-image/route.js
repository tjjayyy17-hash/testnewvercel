import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { cleanContractId, localAssetPath } from "../../../lib/selfhost";
import { fetchAllowedImage, resolveToken } from "../../../lib/token-resolver";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request) {
  const url = new URL(request.url);
  const contractId =
    cleanContractId(url.searchParams.get("ca")) ||
    cleanContractId(url.searchParams.get("contract_id")) ||
    cleanContractId(url.searchParams.get("contract")) ||
    cleanContractId(url.searchParams.get("id"));

  if (!contractId) {
    return new Response("Missing contract id.", { status: 400 });
  }

  const token = await resolveToken(contractId);

  if (token.remoteImage) {
    const remote = await fetchAllowedImage(token.remoteImage).catch(() => null);
    if (remote) {
      return new Response(remote.body, {
        status: 200,
        headers: {
          "Content-Type": remote.contentType,
          "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800"
        }
      });
    }
  }

  const fallback = await readPublicAsset(localAssetPath(token.image)).catch(() => readPublicAsset("/tokens/default/logo.svg"));
  return new Response(fallback.body, {
    status: 200,
    headers: {
      "Content-Type": fallback.contentType,
      "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800"
    }
  });
}

async function readPublicAsset(assetPath) {
  const clean = String(assetPath || "/tokens/default/logo.svg")
    .split(/[?#]/)[0]
    .replace(/^\/+/, "");
  const filePath = join(process.cwd(), "public", clean);
  const body = await readFile(filePath);
  return {
    body,
    contentType: mimeForPath(filePath)
  };
}

function mimeForPath(filePath) {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  return "image/png";
}
