import { authorizeProductPriceRight } from "../../../../../lib/product-access";
import {
  isValidEffectiveDate,
  validatePriceInput,
} from "../../../../../lib/price-validation.mjs";
import { priceDatabaseError, toPriceHistoryRow } from "../../../../../lib/price-response.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function hasValidIds(productId, priceId) {
  return (
    typeof productId === "string" &&
    productId.length > 0 &&
    productId.length <= 20 &&
    isValidEffectiveDate(priceId)
  );
}

export async function PATCH(request, { params }) {
  const authorization = await authorizeProductPriceRight(request, "edit");
  if (authorization.response) {
    return authorization.response;
  }

  const { id, priceId } = await params;
  if (!hasValidIds(id, priceId)) {
    return Response.json({ error: "Choose a valid price to update." }, { status: 400 });
  }

  let input;
  try {
    input = await request.json();
  } catch {
    return Response.json({ error: "Submit a valid amount and effective date." }, { status: 400 });
  }

  const validation = validatePriceInput(input);
  if (validation.errors) {
    return Response.json(
      { error: "Check the highlighted price fields.", errors: validation.errors },
      { status: 422 },
    );
  }

  try {
    const { data, error } = await authorization.supabase.rpc("erp_catalogue_price_write", {
      p_action: "edit", p_prodcode: id, p_price_id: priceId,
      p_amount: validation.value.amount, p_effective_date: validation.value.effective_date,
    });
    const failure = priceDatabaseError(error);
    if (failure) return failure;
    if (error) {
      console.error("Could not update a product price.", error);
      return Response.json({ error: "Price could not be updated." }, { status: 500 });
    }
    if (!data) {
      return Response.json({ error: "Price was not found for this product." }, { status: 404 });
    }

    return Response.json({ price: toPriceHistoryRow(data) });
  } catch (error) {
    console.error("Could not reach Supabase while updating a product price.", error);
    return Response.json(
      { error: "Price could not be updated. Check your connection and try again." },
      { status: 502 },
    );
  }
}

export async function DELETE(request, { params }) {
  const authorization = await authorizeProductPriceRight(request, "delete");
  if (authorization.response) {
    return authorization.response;
  }

  const { id, priceId } = await params;
  if (!hasValidIds(id, priceId)) {
    return Response.json({ error: "Choose a valid price to delete." }, { status: 400 });
  }

  try {
    const { data, error } = await authorization.supabase.rpc("erp_catalogue_price_write", {
      p_action: "delete", p_prodcode: id, p_price_id: priceId,
    });
    const failure = priceDatabaseError(error);
    if (failure) return failure;

    if (error) {
      console.error("Could not delete a product price.", error);
      return Response.json({ error: "Price could not be deleted." }, { status: 500 });
    }
    if (!data) {
      return Response.json({ error: "Price was not found for this product." }, { status: 404 });
    }

    return Response.json({ price: toPriceHistoryRow(data) });
  } catch (error) {
    console.error("Could not reach Supabase while deleting a product price.", error);
    return Response.json(
      { error: "Price could not be deleted. Check your connection and try again." },
      { status: 502 },
    );
  }
}

export async function POST(request, { params }) {
  const authorization = await authorizeProductPriceRight(request, "edit");
  if (authorization.response) return authorization.response;
  const { id, priceId } = await params;
  if (!hasValidIds(id, priceId)) return Response.json({ error: "Choose a valid price to restore." }, { status: 400 });
  try {
    const { data, error } = await authorization.supabase.rpc("erp_catalogue_price_write", {
      p_action: "restore", p_prodcode: id, p_price_id: priceId,
    });
    const failure = priceDatabaseError(error);
    if (failure) return failure;
    if (error) return Response.json({ error: "Price could not be restored." }, { status: 500 });
    if (!data) return Response.json({ error: "Deleted price was not found for this product." }, { status: 404 });
    return Response.json({ price: toPriceHistoryRow(data) });
  } catch {
    return Response.json({ error: "Price could not be restored. Check your connection and try again." }, { status: 502 });
  }
}
