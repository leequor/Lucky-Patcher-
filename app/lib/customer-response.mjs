export const CUSTOMER_COLUMNS = "id:custno, code:custno, name:custname, address, pay_terms:payterm";

export function customerDatabaseError(error) {
  if (error?.code === "23505") {
    return Response.json({ error: "A customer with this code already exists.", errors: { code: "This code is already in use." } }, { status: 409 });
  }
  if (error?.code === "42501") {
    return Response.json({ error: "You are not allowed to change this customer." }, { status: 403 });
  }
  if (["23503", "23514", "22001", "22003", "22007", "22008"].includes(error?.code)) {
    return Response.json({ error: "The customer details are not valid or the record is no longer available." }, { status: 409 });
  }
  return null;
}
