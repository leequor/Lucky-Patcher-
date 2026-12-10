import { authorizeProductPriceRight } from "../../../../lib/product-access";
import { validatePriceInput } from "../../../../lib/price-validation.mjs";
import { priceDatabaseError, toPriceHistoryRow } from "../../../../lib/price-response.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isValidProductId(id) {
  return typeof id === "string" && id.length > 0 && id.length <= 20;
}

export async function GET(request, { params }) {
  const authorization = await authorizeProductPriceRight(request, "view");
  if (authorization.response) {
    return authorization.response;
  }

  const { id } = await params;
  if (!isValidProductId(id)) {
    return Response.json({ error: "Choose a valid product to view price history." }, { status: 400 });
  }

  const status = new URL(request.url).searchParams.get("status") || "active";
  if (!["active", "deleted", "all"].includes(status)) {
    return Response.json({ error: "Choose a valid price status." }, { status: 400 });
  }

  try {
    const { data, error } = await authorization.supabase.rpc("erp_catalogue_list", {
      p_entity: "price", p_parent: id, p_status: status,
    });

    if (error) {
      if (error.code === "42501") return Response.json({ error: "You are not allowed to view this price history." }, { status: 403 });
      if (error.code === "P0002") return Response.json({ error: "Active product was not found." }, { status: 404 });
      console.error("Could not load product price history.", error);
      return Response.json(
        { error: "Price history could not be loaded. Please try again." },
        { status: 500 },
      );
    }

    return Response.json({ prices: data.records, counts: data.counts });
  } catch (error) {
    console.error("Could not reach Supabase while loading product price history.", error);
    return Response.json(
      { error: "Price history could not be loaded. Check your connection and try again." },
      { status: 502 },
    );
  }
}

export async function POST(request, { params }) {
  const authorization = await authorizeProductPriceRight(request, "add");
  if (authorization.response) {
    return authorization.response;
  }

  const { id } = await params;
  if (!isValidProductId(id)) {
    return Response.json({ error: "Choose a valid product to add a price." }, { status: 400 });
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
      p_action: "add", p_prodcode: id,
      p_amount: validation.value.amount, p_effective_date: validation.value.effective_date,
    });
    const failure = priceDatabaseError(error);
    if (failure) return failure;
    if (error) {
      console.error("Could not add a product price.", error);
      return Response.json({ error: "Price could not be added." }, { status: 500 });
    }

    return Response.json({ price: toPriceHistoryRow(data) }, { status: 201 });
  } catch (error) {
    console.error("Could not reach Supabase while adding a product price.", error);
    return Response.json(
      { error: "Price could not be added. Check your connection and try again." },
      { status: 502 },
    );
  }
}
