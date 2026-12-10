import { authorizeUserRight, getUserRights } from "./user-access";

const CUSTOMER_RIGHTS = {
  view: "customers.view",
  add: "customers.add",
  edit: "customers.edit",
  delete: "customers.delete",
  restore: "customers.restore",
};

export async function getCustomerRights(request) {
  const access = await getUserRights(request, CUSTOMER_RIGHTS, "Customer");
  if (access.response) return access;
  try {
    const { data, error } = await access.supabase.rpc("erp_catalogue_can_manage_deleted", { p_code: "customers.view" });
    if (error) throw error;
    return { ...access, canSeeDeleted: data === true };
  } catch {
    return { response: Response.json({ error: "Customer access could not be checked. Please try again." }, { status: 503 }) };
  }
}

export function authorizeCustomerRight(request, right) {
  return authorizeUserRight(request, CUSTOMER_RIGHTS, "Customer", right);
}

export function authorizeCustomerView(request) {
  return authorizeCustomerRight(request, "view");
}
