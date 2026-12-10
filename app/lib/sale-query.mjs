export const SALE_PAGE_SIZE = 20;

export function parseSaleListParams(searchParams) {
  const search = (searchParams.get("search") || "").trim();
  const rawPage = searchParams.get("page") || "1";
  const rawPageSize = searchParams.get("pageSize") || String(SALE_PAGE_SIZE);
  const status = searchParams.get("status") || "active";
  const page = Number(rawPage);
  const pageSize = Number(rawPageSize);

  if (!/^\d+$/.test(rawPage) || !Number.isSafeInteger(page) || page < 1 || page > 21474836) {
    return { error: "Page must be a positive whole number." };
  }
  if (!/^\d+$/.test(rawPageSize) || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    return { error: "Page size must be between 1 and 100." };
  }
  if (search.length > 100) {
    return { error: "Search must be 100 characters or fewer." };
  }
  if (!["active", "deleted", "all"].includes(status)) {
    return { error: "Choose a valid sale status." };
  }

  return { filters: { search, status, page, pageSize } };
}

export function escapeSaleSearch(value) {
  return value.replaceAll("\\", "\\\\").replaceAll("*", "\\*").replaceAll("%", "\\%");
}
