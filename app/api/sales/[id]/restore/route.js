import { authorizeSalesRight } from "../../../../lib/sales-access";
import { saleRpc, validSaleId } from "../../../../lib/sale-rpc.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request, { params }) {
  const access = await authorizeSalesRight(request, "restore");
  if (access.response) return access.response;
  const { id } = await params;
  if (!validSaleId(id)) return Response.json({ error: "Choose a valid sale." }, { status: 400 });
  return saleRpc(access.supabase, "erp_sale_lifecycle", { p_saleno: id, p_restore: true });
}
