export const REPORTS = [
  { id: "top-customers", label: "Top Customers", title: "Top Customers by Sales", ranking: true },
  { id: "products", label: "Product Master List", title: "Product Master List (Current Price)" },
  { id: "top-products", label: "Top Products", title: "Top Products by Sales Amount", ranking: true },
  { id: "employees-active", label: "Active Employees", title: "Active Employees (Not Separated)" },
  { id: "employees-all", label: "All Employees", title: "All Employees (Including Separated)" },
  { id: "employee-history", label: "Employee Job History", title: "Employee Job History", employee: true, dates: true },
  { id: "top-sales", label: "Top Sales", title: "Top Sales", ranking: true },
];

export const BALANCE_REPORTS = [
  { id: "balances-transactions", label: "Transaction Balances", title: "Transaction Balances", dates: true },
  { id: "balances-customers", label: "Customer Balances", title: "Customer Balances", dates: true },
];

export function getReport(id) {
  return [...REPORTS, ...BALANCE_REPORTS].find((report) => report.id === id);
}
