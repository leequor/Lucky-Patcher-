import { authorizeProductRight } from "../../../../lib/product-access";
import { validateProductStockInput } from "../../../../lib/product-stock-validation.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(request, { params }) {
  const access = await authorizeProductRight(request, "edit");
  if (access.response) return access.response;
  if (!["admin", "superadmin"].includes(access.profile?.role)) return Response.json({ error: "Only an active administrator can record stock counts." }, { status: 403 });
  const { id } = await params;
  if (typeof id !== "string" || !id.trim() || id.length > 20 || /[\u0000-\u001f\u007f]/.test(id)) return Response.json({ error: "Choose a valid product." }, { status: 400 });
  let input;
  try { input = await request.json(); } catch { return Response.json({ error: "Submit a stock count and reason." }, { status: 400 }); }
  const parsed = validateProductStockInput(input);
  if (parsed.error) return Response.json({ error: parsed.error }, { status: 422 });
  try {
    const { data, error } = await access.supabase.rpc("erp_set_product_stock", {
      p_prodcode: id, p_on_hand: parsed.value.stockOnHand, p_expected_version: parsed.value.expectedVersion, p_reason: parsed.value.reason,
    });
    if (error) {
      const status = { "40001": 409, "23514": 409, "22023": 422, "42501": 403, "P0002": 404 }[error.code] || 502;
      return Response.json({ error: error.code === "40001" ? "Stock changed. Reload the product before recording another count." : "The stock count could not be saved. Reload and check your access and count." }, { status });
    }
    if (data?.productCode !== id || !Number.isSafeInteger(data.stockOnHand) || data.stockOnHand < 0 || data.stockOnHand > 99999999999
      || !Number.isSafeInteger(data.stockVersion) || data.stockVersion < 1) return Response.json({ error: "The stock count could not be verified. Reload before retrying." }, { status: 502 });
    return Response.json({ stock: data }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json({ error: "The stock count could not be confirmed. Reload before retrying." }, { status: 502 });
  }
}
