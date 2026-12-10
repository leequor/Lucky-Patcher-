import { getUserRights } from "./user-access";
import { saleRpc } from "./sale-rpc.mjs";

const SALES_RIGHTS = {
  view: "sales.view",
  add: "sales.add",
  edit: "sales.edit",
  delete: "sales.delete",
  restore: "sales.restore",
  detailView: "sales.detailView",
  detailAdd: "sales.detailAdd",
  detailEdit: "sales.detailEdit",
  detailDelete: "sales.detailDelete",
};

export async function getSalesRights(request) {
  const access = await getUserRights(request, SALES_RIGHTS, "Sales");
  if (access.response) return access;
  // The database is authoritative for blocked accounts, module state and action rights.
  const response = await saleRpc(access.supabase, "erp_sales_access", {});
  if (!response.ok) return { response };
  const result = await response.json();
  return { supabase: access.supabase, rights: result.rights, canSeeDeleted: result.canSeeDeleted };
}

export async function authorizeSalesRight(request, right) {
  const access = await getSalesRights(request);
  if (access.response) return access;
  if (!access.rights?.view || !access.rights?.[right]) {
    return { response: Response.json({ error: `You do not have the Sales ${right} right.` }, { status: 403 }) };
  }
  return access;
}
