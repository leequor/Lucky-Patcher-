export const WORKSPACE_GROUPS = ["Business", "People", "Administration"];

export const WORKSPACES = [
  { id: "sales", href: "/sales", label: "Sales", group: "Business", icon: "receipt", description: "Sales orders, line items and customer payments." },
  { id: "customers", href: "/customers", label: "Customers", group: "Business", icon: "customers", description: "Customer accounts, addresses and payment terms." },
  { id: "products", href: "/products", label: "Products", group: "Business", icon: "box", description: "The product catalogue and effective-date prices." },
  { id: "employees", href: "/employees", label: "Employees", group: "People", icon: "people", description: "Employee profiles, appointments and employment history." },
  { id: "departments", href: "/departments", label: "Departments", group: "People", icon: "building", description: "The departments that make up Hope Inc." },
  { id: "jobs", href: "/jobs", label: "Job positions", group: "People", icon: "briefcase", description: "Job titles and the positions assigned to employees." },
  { id: "reports", href: "/reports", label: "Reports", group: "Administration", icon: "chart", description: "Sales rankings, account balances and master reports." },
  { id: "users", href: "/users", label: "User management", group: "Administration", icon: "shield", description: "Account approvals, roles and individual access rights." },
  { id: "audit", href: "/audit", label: "Audit log", group: "Administration", icon: "history", description: "A record of changes and the people who made them." },
];

export function availableWorkspaces(modules, search = "") {
  const query = search.trim().toLocaleLowerCase();
  return WORKSPACES.filter((item) => modules?.[item.id] === true &&
    `${item.label} ${item.description}`.toLocaleLowerCase().includes(query));
}
