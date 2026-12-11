import { authorizeSalesRight } from "../../../../../lib/sales-access";
import { validateSaleDetailInput } from "../../../../../lib/sale-detail-validation.mjs";
import { saleInput, saleRpc, validDetailId, validSaleId } from "../../../../../lib/sale-rpc.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(request, { params }) {
  const access = await authorizeSalesRight(request, "detailEdit");
  if (access.response) return access.response;
  const { id, detailId } = await params;
  if (!validSaleId(id) || !validDetailId(detailId)) return Response.json({ error: "Choose a valid sale line item." }, { status: 400 });
  const input = await saleInput(request, validateSaleDetailInput);
  if (input.response) return input.response;
  return saleRpc(access.supabase, "erp_mutate_sale_detail", {
    p_saleno: id, p_detail_id: detailId, p_action: "edit", p_input: input.value,
  });
}

export async function DELETE(request, { params }) {
  const access = await authorizeSalesRight(request, "detailDelete");
  if (access.response) return access.response;
  const { id, detailId } = await params;
  if (!validSaleId(id) || !validDetailId(detailId)) return Response.json({ error: "Choose a valid sale line item." }, { status: 400 });
  return saleRpc(access.supabase, "erp_mutate_sale_detail", {
    p_saleno: id, p_detail_id: detailId, p_action: "delete", p_input: {},
  });
}
