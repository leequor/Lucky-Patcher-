export const PRODUCT_COLUMNS = "id:prodcode, code:prodcode, description, unit";

export function productDatabaseError(error) {
  if (error?.code === "23505") {
    return Response.json({ error: "A product with this code already exists.", errors: { code: "This code is already in use." } }, { status: 409 });
  }
  if (error?.code === "42501") {
    return Response.json({ error: "You are not allowed to change this product." }, { status: 403 });
  }
  if (["23503", "23514", "22001", "22003", "22007", "22008"].includes(error?.code)) {
    return Response.json({ error: "The product details are not valid or the record has active price history or sale details." }, { status: 409 });
  }
  return null;
}
