import { authorizeSalesRight } from "../../../../../lib/sales-access";
import { validateSaleDetailInput } from "../../../../../lib/sale-detail-validation.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(request, { params }) {
  const authorization = await authorizeSalesRight(request, "add");
  if (authorization.response) return authorization.response;
  const { id, detailId } = await params;
  if (!id || !detailId) return Response.json({ error: "Choose a valid sale line item." }, { status: 400 });

  let input;
  try {
    input = await request.json();
  } catch {
    return Response.json({ error: "Submit valid sale detail information." }, { status: 400 });
  }
  const validation = validateSaleDetailInput(input);
  if (validation.errors) {
    return Response.json({ error: "Check the highlighted line-item fields.", errors: validation.errors }, { status: 422 });
  }

  try {
    const { data: saleRows, error: saleError } = await authorization.supabase
      .from("sale")
      .select("saledate")
      .eq("saleno", id)
      .eq("is_deleted", false)
      .limit(1);
    if (saleError || !saleRows?.length) {
      return Response.json({ error: "The sale could not be found." }, { status: 404 });
    }
    const { data: prices, error: priceError } = await authorization.supabase.rpc(
      "get_product_price_as_of",
      { p_prodcode: validation.value.productCode, p_as_of_date: saleRows[0].saledate },
    );
    if (priceError) return Response.json({ error: "The product price could not be loaded." }, { status: 500 });
    if (!prices?.length) {
      return Response.json({ error: "No product price applies on this sale date.", errors: { productCode: "Choose a product with a price." } }, { status: 409 });
    }

    const { count, error } = await authorization.supabase
      .from("sale_detail")
      .update({
        prodcode: validation.value.productCode,
        quantity: Number(validation.value.quantity),
        unitprice: prices[0].unitprice,
      }, { count: "exact" })
      .eq("id", detailId)
      .eq("saleno", id)
      .eq("is_deleted", false);
    if (error?.code === "23505") {
      return Response.json({ error: "This product is already on the sale.", errors: { productCode: "Choose a different product." } }, { status: 409 });
    }
    if (error) return Response.json({ error: "Line item could not be updated." }, { status: 500 });
    if (count !== 1) return Response.json({ error: "Line item could not be found." }, { status: 404 });
    return Response.json({ success: true });
  } catch (error) {
    console.error("Could not reach Supabase while updating sale detail.", error);
    return Response.json({ error: "Line item could not be updated. Check your connection and try again." }, { status: 502 });
  }
}

export async function DELETE(request, { params }) {
  const authorization = await authorizeSalesRight(request, "delete");
  if (authorization.response) return authorization.response;
  const { id, detailId } = await params;
  if (!id || !detailId) return Response.json({ error: "Choose a valid sale line item." }, { status: 400 });

  try {
    const { count, error } = await authorization.supabase
      .from("sale_detail")
      .update({ is_deleted: true }, { count: "exact" })
      .eq("id", detailId)
      .eq("saleno", id)
      .eq("is_deleted", false);
    if (error) return Response.json({ error: "Line item could not be deleted." }, { status: 500 });
    if (count !== 1) return Response.json({ error: "Line item could not be found." }, { status: 404 });
    return Response.json({ success: true });
  } catch (error) {
    console.error("Could not reach Supabase while deleting sale detail.", error);
    return Response.json({ error: "Line item could not be deleted. Check your connection and try again." }, { status: 502 });
  }
}
