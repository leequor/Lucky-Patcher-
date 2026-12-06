export const AUDIT_PAGE_SIZE = 20;

export function parseAuditParams(searchParams) {
  const entityType = (searchParams.get("entityType") || "").trim();
  const action = (searchParams.get("action") || "").trim().toLowerCase();
  const search = (searchParams.get("search") || "").trim();
  const rawPage = searchParams.get("page") || "1";
  const rawPageSize = searchParams.get("pageSize") || String(AUDIT_PAGE_SIZE);
  const page = Number(rawPage);
  const pageSize = Number(rawPageSize);

  if (!Number.isInteger(page) || page < 1) {
    return { error: "Page must be a positive whole number." };
  }
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    return { error: "Page size must be between 1 and 100." };
  }
  if (entityType.length > 50 || action.length > 20 || search.length > 100) {
    return { error: "Audit filters must be 100 characters or fewer." };
  }
  if (action && !["insert", "update", "delete", "restore"].includes(action)) {
    return { error: "Choose a valid audit action." };
  }

  return {
    filters: { entityType, action, search, page, pageSize },
  };
}
