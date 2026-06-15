import { cleanContractId } from "../../../lib/selfhost";
import { renderPortalHTML } from "../../../lib/portal-renderer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request, context) {
  const params = await context.params;
  const contractId = cleanContractId(params?.contract_id);

  if (!contractId) {
    return new Response("Invalid contract id.", { status: 400 });
  }

  const html = await renderPortalHTML({ request, contractId });

  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, s-maxage=60, stale-while-revalidate=600",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

export async function HEAD(request, context) {
  const response = await GET(request, context);
  return new Response(null, {
    status: response.status,
    headers: response.headers
  });
}
