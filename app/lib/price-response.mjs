export function toPriceHistoryRow(row) {
  return { id: row.effdate, amount: row.unitprice, effective_date: row.effdate };
}

export function priceDatabaseError(error) {
  if (error?.code === "23505") {
    return Response.json({ error: "A price already exists for this product and effective date, including deleted history.", errors: { effective_date: "Choose a different effective date or ask an administrator to restore the deleted price." } }, { status: 409 });
  }
  if (error?.code === "42501") {
    return Response.json({ error: "You are not allowed to change this price." }, { status: 403 });
  }
  if (["23503", "23514", "22001", "22003", "22007", "22008"].includes(error?.code)) {
    return Response.json({ error: "Use a valid price and effective date for an active product." }, { status: 409 });
  }
  return null;
}
