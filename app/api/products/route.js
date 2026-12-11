
import { authorizeProductRight } from "../../lib/product-access";
import { parseProductListParams } from "../../lib/product-query.mjs";
import { validateProductInput } from "../../lib/product-validation.mjs";
import { PRODUCT_COLUMNS, productDatabaseError } from "../../lib/product-response.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const parsed = parseProductListParams(new URL(request.url).searchParams);

  if (parsed.error) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  const { search, unit, status, page, pageSize } = parsed.filters;

  const authorization = await authorizeProductRight(
    request,
    "view",
  );
  if (authorization.response) {
    return authorization.response;
  }

  const firstRow = (page - 1) * pageSize;

  if (
    !Number.isSafeInteger(firstRow) ||
    !Number.isSafeInteger(firstRow + pageSize - 1)
  ) {
    return Response.json(
      { error: "The requested page is outside the supported range." },
      { status: 400 },
    );
  }

  try {
    const { data, error } = await authorization.supabase.rpc("erp_catalogue_list", {
      p_entity: "product", p_search: search, p_filter: unit,
      p_status: status, p_page: page, p_page_size: pageSize,
    });

    if (error) {
      if (error.code === "42501") return Response.json({ error: "Only administrators can view deleted products." }, { status: 403 });
      console.error("Could not load product records.", error);

      return Response.json(
        { error: "Products could not be loaded. Please try again." },
        { status: 500 },
      );
    }

    return Response.json({
      products: data.records,
      total: data.total,
      counts: data.counts,
      page,
      pageSize,
    });
  } catch (error) {
    console.error("Could not reach Supabase while loading products.", error);

    return Response.json(
      { error: "Products could not be loaded. Check your connection and try again." },
      { status: 502 },
    );
  }
}

export async function POST(request) {
  const authorization = await authorizeProductRight(request, "add");

  if (authorization.response) {
    return authorization.response;
  }

  let input;

  try {
    input = await request.json();
  } catch {
    return Response.json(
      { error: "Submit valid product details." },
      { status: 400 },
    );
  }

  const validation = validateProductInput(input);

  if (validation.errors) {
    return Response.json(
      { error: "Check the highlighted product fields.", errors: validation.errors },
      { status: 422 },
    );
  }

  try {
    const { data, error } = await authorization.supabase
      .from("product")
      .insert({
        prodcode: validation.value.code,
        description: validation.value.description,
        unit: validation.value.unit,
      })
      .select(PRODUCT_COLUMNS)
      .single();

    const failure = productDatabaseError(error);
    if (failure) return failure;

    if (error) {
      console.error("Could not create product.", error);

      return Response.json(
        { error: "Product could not be created." },
        { status: 500 },
      );
    }

    return Response.json({ product: { ...data, current_price: null } }, { status: 201 });
  } catch (error) {
    console.error("Could not reach Supabase while creating a product.", error);

    return Response.json(
      { error: "Product could not be created. Check your connection and try again." },
      { status: 502 },
    );
  }
}
