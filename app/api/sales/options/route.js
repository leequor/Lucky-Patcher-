import { authorizeSalesRight } from "../../../lib/sales-access";
import { saleRpc } from "../../../lib/sale-rpc.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const access = await authorizeSalesRight(request, "view");
  if (access.response) return access.response;
  const saleDate = new URL(request.url).searchParams.get("saleDate") || null;
  return saleRpc(access.supabase, "erp_sales_options", { p_sale_date: saleDate });
}
