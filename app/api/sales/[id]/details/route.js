import { authorizeSalesRight } from "../../../../lib/sales-access";
import { validateSaleDetailInput } from "../../../../lib/sale-detail-validation.mjs";
import { saleInput, saleRpc, validSaleId } from "../../../../lib/sale-rpc.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request, { params }) {
  const access = await authorizeSalesRight(request, "detailView");
  if (access.response) return access.response;
  const { id } = await params;
  if (!validSaleId(id)) return Response.json({ error: "Choose a valid sale." }, { status: 400 });
  const status = new URL(request.url).searchParams.get("status") || "active";
  if (!["active", "deleted", "all"].includes(status)) return Response.json({ error: "Choose a valid line-item status." }, { status: 400 });
  return saleRpc(access.supabase, "erp_sale_snapshot", { p_saleno: id, p_detail_status: status });
}

export async function POST(request, { params }) {
  const access = await authorizeSalesRight(request, "detailAdd");
  if (access.response) return access.response;
  const { id } = await params;
  if (!validSaleId(id)) return Response.json({ error: "Choose a valid sale." }, { status: 400 });
  const input = await saleInput(request, validateSaleDetailInput);
  if (input.response) return input.response;
  return saleRpc(access.supabase, "erp_mutate_sale_detail", {
    p_saleno: id, p_detail_id: null, p_action: "add", p_input: input.value,
  }, 201);
}
