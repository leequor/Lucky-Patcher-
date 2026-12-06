import { authorizeUserRight, getUserRights } from "./user-access";

const SALES_RIGHTS = {
  view: "sales.view",
  add: "sales.add",
  delete: "sales.delete",
  restore: "sales.restore",
};

export function getSalesRights(request) {
  return getUserRights(request, SALES_RIGHTS, "Sales");
}

export function authorizeSalesRight(request, right) {
  return authorizeUserRight(request, SALES_RIGHTS, "Sales", right);
}
