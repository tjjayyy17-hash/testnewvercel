import { cleanContractId } from "../../../lib/selfhost";
import { resolveToken } from "../../../lib/token-resolver";

export async function GET(request) {
  const url = new URL(request.url);
  const contractId =
    cleanContractId(url.searchParams.get("ca")) ||
    cleanContractId(url.searchParams.get("contract_id")) ||
    cleanContractId(url.searchParams.get("contract")) ||
    cleanContractId(url.searchParams.get("id"));

  if (!contractId) {
    return Response.json({ error: "missing_contract_id" }, { status: 400 });
  }

  return Response.json(await resolveToken(contractId), {
    headers: {
      "Cache-Control": "public, s-maxage=60, stale-while-revalidate=600"
    }
  });
}
