import { formatReportMoney, formatReportStatus } from "./report-format.mjs";

const money = (value) => formatReportMoney(value);
const text = (value) => value === null || value === undefined || value === "" ? "—" : String(value);
const customer = (_, row) => [row.customerCode, row.customerName].filter(Boolean).join(" — ") || "Unavailable customer";
const field = (key, label, format = text) => ({ key, label, format });

export function reportColumns(report, salaryVisible = false) {
  if (report === "products") return [field("code", "Product code"), field("description", "Description"), field("unit", "Unit"), field("unitPrice", "Current price", money), field("priceEffectiveDate", "Price effective date")];
  if (report.startsWith("employees-")) return [
    field("employeeCode", "Employee no."), field("lastName", "Last name"), field("firstName", "First name"), field("gender", "Gender"),
    field("birthDate", "Birth date"), field("serviceDate", "Hire / service date"),
    ...(report === "employees-all" ? [field("separationDate", "Separation date"), field("status", "Status", (_, row) => formatReportStatus(row))] : []),
  ];
  if (report === "employee-history") return [
    field("effectiveDate", "Effective date"), field("jobCode", "Job code"), field("jobTitle", "Job"),
    field("departmentCode", "Department code"), field("departmentName", "Department"), field("action", "Action"),
    ...(salaryVisible ? [field("salary", "Salary", money)] : []),
  ];
  if (report === "top-customers") return [field("code", "Customer no."), field("name", "Customer name"), field("saleCount", "Sales"), field("revenue", "Total sales", money)];
  if (report === "top-products") return [field("code", "Product code"), field("name", "Description"), field("quantity", "Quantity sold"), field("revenue", "Sales amount", money)];
  if (report === "balances-customers") return [field("customer", "Customer", customer), field("saleCount", "Sales"), field("total", "Total", money), field("paid", "Paid", money), field("balance", "Balance", money)];
  if (["top-sales", "balances-transactions"].includes(report)) return [
    field("transaction", "Transaction"), field("saleDate", "Sale date"), field("customer", "Customer", customer),
    field("employeeName", "Salesperson"), field("total", "Total", money),
    ...(report === "balances-transactions" ? [field("paid", "Paid", money), field("balance", "Balance", money)] : []),
  ];
  return [];
}

export function reportFilterSummary(report, filters, employee) {
  const parts = [];
  if (report.ranking || report.dates) {
    parts.push(`${filters.startDate || "Any date"} to ${filters.endDate || "Any date"} (inclusive)`);
  }
  if (report.ranking) parts.push(`Top ${filters.limit}`);
  if (report.employee && employee) parts.push(`${employee.code} — ${employee.name}`);
  return parts.join(" · ") || "All non-deleted records";
}
