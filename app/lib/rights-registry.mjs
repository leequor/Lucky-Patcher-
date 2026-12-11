import { businessDate } from "./business-time.mjs";

// The 36 action/report checkboxes and five module switches in asd.html.
export const PERMISSION_GROUPS = [
  { key: "customers", label: "Customer management", view: "customers.view", items: {
    "customers.add": "Add Customer", "customers.edit": "Edit Customer", "customers.delete": "Delete Customer",
  } },
  { key: "products", label: "Product management", view: "products.view", items: {
    "products.add": "Add Product", "products.edit": "Edit Product", "products.delete": "Delete Product",
    "products.priceAdd": "Add Price", "products.priceEdit": "Edit Price", "products.priceDelete": "Delete Price",
  } },
  { key: "hr", label: "Human resources", view: "hr.view", items: {
    "hr.jobAdd": "Add Job", "hr.jobEdit": "Edit Job", "hr.jobDelete": "Delete Job",
    "hr.deptAdd": "Add Department", "hr.deptEdit": "Edit Department", "hr.deptDelete": "Delete Department",
    "hr.empAdd": "Add Employee", "hr.empEdit": "Edit Employee", "hr.empDelete": "Delete Employee",
    "hr.jhView": "View Job History", "hr.jhAdd": "Add Job History", "hr.jhEdit": "Edit Job History", "hr.jhDelete": "Delete Job History",
  } },
  { key: "sales", label: "Sales", view: "sales.view", items: {
    "sales.add": "Add Sale", "sales.edit": "Edit Sale", "sales.delete": "Delete Sale",
    "sales.detailView": "View Sale Details", "sales.detailAdd": "Add Sale Detail",
    "sales.detailEdit": "Edit Sale Detail", "sales.detailDelete": "Delete Sale Detail",
  } },
  { key: "reports", label: "Reports", view: "reports.view", items: {
    "reports.topCustomers": "Top Customers", "reports.productMaster": "Product Master List",
    "reports.topProducts": "Top Products", "reports.activeEmployees": "Active Employees",
    "reports.allEmployees": "All Employees", "reports.empJobHistory": "Employee Job History", "reports.topSales": "Top Sales",
  } },
];

export const MODULE_KEYS = PERMISSION_GROUPS.map(({ key }) => key);
export const ACTION_RIGHTS = Object.fromEntries(PERMISSION_GROUPS.flatMap(({ items }) => Object.entries(items)));
export const ALL_RIGHT_CODES = PERMISSION_GROUPS.flatMap(({ view, items }) => [view, ...Object.keys(items)]);
export const RIGHT_ALIASES = {
  "products.price.view": "products.view", "products.price.add": "products.priceAdd",
  "products.price.edit": "products.priceEdit", "products.price.delete": "products.priceDelete",
  "departments.view": "hr.view", "jobs.view": "hr.view", "employees.view": "hr.view",
  "jobs.add": "hr.jobAdd", "jobs.edit": "hr.jobEdit", "jobs.delete": "hr.jobDelete",
  "departments.add": "hr.deptAdd", "departments.edit": "hr.deptEdit", "departments.delete": "hr.deptDelete",
  "employees.add": "hr.empAdd", "employees.edit": "hr.empEdit", "employees.delete": "hr.empDelete",
  "employees.history.view": "hr.jhView", "employees.history.add": "hr.jhAdd",
  "employees.history.edit": "hr.jhEdit", "employees.history.delete": "hr.jhDelete",
  "sales.details.view": "sales.detailView", "sales.details.add": "sales.detailAdd",
  "sales.details.edit": "sales.detailEdit", "sales.details.delete": "sales.detailDelete",
  "sales.detail.view": "sales.detailView", "sales.detail.add": "sales.detailAdd",
  "sales.detail.edit": "sales.detailEdit", "sales.detail.delete": "sales.detailDelete",
  "reports.top-customers": "reports.topCustomers", "reports.products": "reports.productMaster",
  "reports.top-products": "reports.topProducts", "reports.employees-active": "reports.activeEmployees",
  "reports.employees-all": "reports.allEmployees", "reports.employee-history": "reports.empJobHistory",
  "reports.top-sales": "reports.topSales",
};

export function canonicalRight(code) {
  return Object.hasOwn(RIGHT_ALIASES, code) ? RIGHT_ALIASES[code] : code;
}

export function accountState(profile, today = businessDate()) {
  if (!profile) return "missing";
  if (profile.is_deleted) return "deleted";
  if (profile.separation_date && profile.separation_date <= today) return "separated";
  if (profile.account_status === "active" && profile.password_setup_required) return "pending";
  return profile.account_status || "pending";
}

export function canManageUsers(profile) {
  return accountState(profile) === "active" && ["superadmin", "admin"].includes(profile.role);
}

export function canManageTarget(actor, target) {
  return canManageUsers(actor) && (actor.role === "superadmin" || target?.role === "user");
}

export function buildAccessSession(profile, assignedRights = [], assignedModules = {}) {
  const status = accountState(profile);
  const active = status === "active";
  const manager = canManageUsers(profile);
  const granted = new Set(assignedRights.map(canonicalRight));
  const switches = Object.fromEntries(PERMISSION_GROUPS.map(({ key }) => [key, active && (manager || profile.role === "user" && assignedModules[key] === true)]));
  const rights = ALL_RIGHT_CODES.filter((code) => switches[code.split(".")[0]] && (manager || granted.has(code)));
  return {
    profile: { id: profile.id, name: profile.name, email: profile.email, role: profile.role, account_status: status },
    modules: {
      customers: rights.includes("customers.view"), products: rights.includes("products.view"),
      departments: rights.includes("hr.view"), jobs: rights.includes("hr.view"), employees: rights.includes("hr.view"),
      sales: rights.includes("sales.view"), reports: rights.includes("reports.view"),
      audit: active && profile.role === "superadmin", users: manager,
    },
    rights,
    canManageUsers: manager,
  };
}

export function hasSessionRight(session, code) {
  if (session.profile.account_status !== "active") return false;
  if (code === "users.manage" || code === "users.view") return session.canManageUsers;
  if (code === "audit.view") return session.modules.audit;
  // Restore is an administrator operation in the supplied guide.
  if (code.endsWith(".restore")) return session.canManageUsers && /^(customers|products|departments|jobs|employees|sales)\.restore$/.test(code);
  // buildAccessSession already removes every right in a disabled module.
  return session.rights.includes(canonicalRight(code));
}
