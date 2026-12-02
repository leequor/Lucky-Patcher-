export const EMPLOYEE_PAGE_SIZE = 20;

export function parseEmployeeListParams(searchParams) {
  const rawPage = searchParams.get("page") || "1";
  const rawPageSize = searchParams.get("pageSize") || String(EMPLOYEE_PAGE_SIZE);
  const search = (searchParams.get("search") || "").trim();
  const role = searchParams.get("role") || "all";
  const status = searchParams.get("status") || "active";

  const page = Number(rawPage);
  const pageSize = Number(rawPageSize);

  if (!Number.isInteger(page) || page < 1) {
    return { error: "Page must be a positive integer." };
  }
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    return { error: "Page size must be between 1 and 100." };
  }
  if (!["all", "superadmin", "admin", "user"].includes(role)) {
    return { error: "Choose a valid employee role." };
  }
  if (!["active", "deleted"].includes(status)) {
    return { error: "Status must be active or deleted." };
  }
  if (search.length > 100) {
    return { error: "Search must be 100 characters or fewer." };
  }

  return { filters: { search, role, status, page, pageSize } };
}

export function escapeEmployeeSearch(search) {
  return search.replaceAll("\\", "\\\\").replaceAll("*", "\\*").replaceAll("%", "\\%");
}
