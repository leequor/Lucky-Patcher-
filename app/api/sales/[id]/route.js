import { authorizeSalesRight } from "../../../lib/sales-access";
import { validateSaleInput } from "../../../lib/sale-validation.mjs";
import { saleInput, saleRpc, validSaleId } from "../../../lib/sale-rpc.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(request, { params }) {
  const access = await authorizeSalesRight(request, "edit");
  if (access.response) return access.response;
  const { id } = await params;
  if (!validSaleId(id)) return Response.json({ error: "Choose a valid sale." }, { status: 400 });
  const input = await saleInput(request, validateSaleInput);
  if (input.response) return input.response;
  return saleRpc(access.supabase, "erp_update_sale", { p_saleno: id, p_input: input.value });
}

export async function DELETE(request, { params }) {
  const access = await authorizeSalesRight(request, "delete");
  if (access.response) return access.response;
  const { id } = await params;
  if (!validSaleId(id)) return Response.json({ error: "Choose a valid sale." }, { status: 400 });
  return saleRpc(access.supabase, "erp_sale_lifecycle", { p_saleno: id, p_restore: false });
}
