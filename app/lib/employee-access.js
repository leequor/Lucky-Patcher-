import { authorizeUserRight, getUserRights } from "./user-access";

const EMPLOYEE_RIGHTS = {
  view: "employees.view",
  add: "employees.add",
  edit: "employees.edit",
};

export function getEmployeeRights(request) {
  return getUserRights(request, EMPLOYEE_RIGHTS, "Employee");
}

export function authorizeEmployeeRight(request, right = "view") {
  return authorizeUserRight(request, EMPLOYEE_RIGHTS, "Employee", right);
}
