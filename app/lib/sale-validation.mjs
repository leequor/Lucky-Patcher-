export function validateSaleInput(input) {
  const customerCode =
    typeof input?.customerCode === "string" ? input.customerCode.trim() : "";
  const salespersonId =
    typeof input?.salespersonId === "string" ? input.salespersonId.trim() : "";
  const saleDate =
    typeof input?.saleDate === "string" ? input.saleDate.trim() : "";

  const errors = {};
  if (!customerCode) {
    errors.customerCode = "Customer is required.";
  }
  if (!salespersonId) {
    errors.salespersonId = "Salesperson is required.";
  }
  const date = new Date(`${saleDate}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(saleDate) ||
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== saleDate
  ) {
    errors.saleDate = "Enter a valid sale date.";
  }

  if (Object.keys(errors).length > 0) return { errors };

  return {
    value: {
      customerCode,
      salespersonId,
      saleDate,
    },
  };
}
