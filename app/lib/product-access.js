import { authorizeUserRight, getUserRights } from "./user-access";

const PRODUCT_PRICE_RIGHTS = {
  view: "products.price.view",
  add: "products.price.add",
  edit: "products.price.edit",
  delete: "products.price.delete",
};

const PRODUCT_RIGHTS = {
  view: "products.view",
  add: "products.add",
  edit: "products.edit",
  delete: "products.delete",
  restore: "products.restore",
  priceView: "products.price.view",
  priceAdd: "products.price.add",
  priceEdit: "products.price.edit",
  priceDelete: "products.price.delete",
};

export async function getProductRights(request) {
  const access = await getUserRights(request, PRODUCT_RIGHTS, "Product");
  if (access.response) return access;
  try {
    const { data, error } = await access.supabase.rpc("erp_catalogue_can_manage_deleted", { p_code: "products.view" });
    if (error) throw error;
    return { ...access, canSeeDeleted: data === true };
  } catch {
    return { response: Response.json({ error: "Product access could not be checked. Please try again." }, { status: 503 }) };
  }
}

export function authorizeProductRight(request, right) {
  return authorizeUserRight(request, PRODUCT_RIGHTS, "Product", right);
}

export function authorizeProductView(request) {
  return authorizeProductRight(request, "view");
}

export function authorizeProductPriceRight(request, right) {
  return authorizeUserRight(request, PRODUCT_PRICE_RIGHTS, "Product price", right);
}
