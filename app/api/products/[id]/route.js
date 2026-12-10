import { authorizeProductRight } from "../../../lib/product-access";
import { validateProductInput } from "../../../lib/product-validation.mjs";
import { PRODUCT_COLUMNS, productDatabaseError } from "../../../lib/product-response.mjs";
import { runProductLifecycleAction } from "../../../lib/product-lifecycle.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(request, { params }) {
  const authorization = await authorizeProductRight(request, "edit");
  if (authorization.response) {
    return authorization.response;
  }

  const { id } = await params;
  if (typeof id !== "string" || !id || id.length > 20) {
    return Response.json({ error: "Choose a valid product to update." }, { status: 400 });
  }

  let input;
  try {
    input = await request.json();
  } catch {
    return Response.json({ error: "Submit valid product details." }, { status: 400 });
  }

  const validation = validateProductInput(input);
  if (validation.errors) {
    return Response.json(
      { error: "Check the highlighted product fields.", errors: validation.errors },
      { status: 422 },
    );
  }

  if (validation.value.code !== id) {
    return Response.json({ error: "Product codes cannot be changed.", errors: { code: "Keep the original product code." } }, { status: 422 });
  }

  try {
    const { data, error } = await authorization.supabase
      .from("product")
      .update({
        description: validation.value.description,
        unit: validation.value.unit,
      })
      .eq("prodcode", id)
      .select(PRODUCT_COLUMNS)
      .maybeSingle();

    const failure = productDatabaseError(error);
    if (failure) return failure;
    if (error) {
      console.error("Could not update product.", error);
      return Response.json({ error: "Product could not be updated." }, { status: 500 });
    }
    if (!data) {
      return Response.json({ error: "Product was not found or is not available." }, { status: 404 });
    }

    return Response.json({ product: data });
  } catch (error) {
    console.error("Could not reach Supabase while updating a product.", error);
    return Response.json(
      { error: "Product could not be updated. Check your connection and try again." },
      { status: 502 },
    );
  }
}

export async function DELETE(request, { params }) {
  const authorization = await authorizeProductRight(request, "delete");
  if (authorization.response) {
    return authorization.response;
  }

  const { id } = await params;
  if (typeof id !== "string" || !id || id.length > 20) {
    return Response.json({ error: "Choose a valid product to delete." }, { status: 400 });
  }

  return runProductLifecycleAction(authorization.supabase, "delete", id);
}
