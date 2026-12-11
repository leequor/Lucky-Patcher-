import { authorizeSalesRight } from "../../../../../../lib/sales-access";
import { saleRpc, validDetailId, validSaleId } from "../../../../../../lib/sale-rpc.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request, { params }) {
  const access = await authorizeSalesRight(request, "restore");
  if (access.response) return access.response;
  const { id, detailId } = await params;
  if (!validSaleId(id) || !validDetailId(detailId)) return Response.json({ error: "Choose a valid sale line item." }, { status: 400 });
  return saleRpc(access.supabase, "erp_mutate_sale_detail", {
    p_saleno: id, p_detail_id: detailId, p_action: "restore", p_input: {},
  });
}
