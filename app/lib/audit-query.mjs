export const AUDIT_PAGE_SIZE = 20;
export const AUDIT_ACTIONS = { insert: "Insert", update: "Update", delete: "Delete", restore: "Restore",
  access_update: "Access change", setup_link_issued: "Password setup link", setup_link_published: "Password setup email accepted" };

export function parseAuditParams(searchParams) {
  const entityType = (searchParams.get("entityType") || "").trim();
  const action = (searchParams.get("action") || "").trim().toLowerCase();
  const search = (searchParams.get("search") || "").trim();
  const rawPage = searchParams.get("page") || "1";
  const rawPageSize = searchParams.get("pageSize") || String(AUDIT_PAGE_SIZE);
  const page = Number(rawPage);
  const pageSize = Number(rawPageSize);

  if (!/^[1-9]\d*$/.test(rawPage) || !Number.isSafeInteger(page)) {
    return { error: "Page must be a positive whole number." };
  }
  if (!/^[1-9]\d*$/.test(rawPageSize) || !Number.isSafeInteger(pageSize) || pageSize > 100) {
    return { error: "Page size must be between 1 and 100." };
  }
  if (entityType.length > 50 || action.length > 50 || search.length > 100) {
    return { error: "Audit filters must be 100 characters or fewer." };
  }
  if (action && !Object.hasOwn(AUDIT_ACTIONS, action)) {
    return { error: "Choose a valid audit action." };
  }
  if (!Number.isSafeInteger((page - 1) * pageSize + pageSize - 1)) {
    return { error: "The requested page is outside the supported range." };
  }

  return {
    filters: { entityType, action, search, page, pageSize },
  };
}
