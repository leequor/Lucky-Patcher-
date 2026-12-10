import { authorizeSalesRight } from "../../lib/sales-access";
import { parseSaleListParams } from "../../lib/sale-query.mjs";
import { validateSaleInput } from "../../lib/sale-validation.mjs";
import { saleInput, saleRpc } from "../../lib/sale-rpc.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const parsed = parseSaleListParams(new URL(request.url).searchParams);
  if (parsed.error) return Response.json({ error: parsed.error }, { status: 400 });
  const access = await authorizeSalesRight(request, "view");
  if (access.response) return access.response;
  const { search, status, page, pageSize } = parsed.filters;
  return saleRpc(access.supabase, "erp_sales_list", {
    p_search: search, p_status: status, p_page: page, p_page_size: pageSize,
  });
}

export async function POST(request) {
  const access = await authorizeSalesRight(request, "add");
  if (access.response) return access.response;
  const input = await saleInput(request, validateSaleInput);
  if (input.response) return input.response;
  return saleRpc(access.supabase, "erp_create_sale", { p_input: input.value }, 201);
}
