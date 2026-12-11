import { authorizeSalesRight } from "../../../../lib/sales-access";
import { validateSalePaymentInput } from "../../../../lib/sale-payment-validation.mjs";
import { saleInput, saleRpc, validSaleId } from "../../../../lib/sale-rpc.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request, { params }) {
  const access = await authorizeSalesRight(request, "view");
  if (access.response) return access.response;
  const { id } = await params;
  if (!validSaleId(id)) return Response.json({ error: "Choose a valid sale." }, { status: 400 });
  return saleRpc(access.supabase, "erp_sale_snapshot", { p_saleno: id, p_detail_status: "active" });
}

export async function POST(request, { params }) {
  const access = await authorizeSalesRight(request, "add");
  if (access.response) return access.response;
  const { id } = await params;
  if (!validSaleId(id)) return Response.json({ error: "Choose a valid sale." }, { status: 400 });
  const input = await saleInput(request, validateSalePaymentInput);
  if (input.response) return input.response;
  if (!input.value.requestId) return Response.json({ error: "A payment request ID is required to prevent duplicate receipts." }, { status: 422 });
  return saleRpc(access.supabase, "erp_record_sale_payment", { p_saleno: id, p_input: input.value }, 201);
}
