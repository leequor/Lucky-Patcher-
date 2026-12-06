export function parseReportParams(searchParams) {
  const rawLimit = searchParams.get("limit") || "10";
  const startDate = searchParams.get("startDate") || "";
  const endDate = searchParams.get("endDate") || "";
  const limit = Number(rawLimit);

  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    return { error: "Top N must be a whole number from 1 to 100." };
  }
  if (startDate && !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    return { error: "Choose a valid start date." };
  }
  if (endDate && !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return { error: "Choose a valid end date." };
  }
  if (startDate && endDate && startDate > endDate) {
    return { error: "Start date must be on or before end date." };
  }

  return { filters: { limit, startDate, endDate } };
}
