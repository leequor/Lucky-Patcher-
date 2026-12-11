import { businessDate } from "./business-time.mjs";

export function isValidSaleDate(value) {
  if (typeof value !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function hasUnexpectedSaleFields(input, allowed) {
  return !input || typeof input !== "object" || Array.isArray(input)
    || Object.keys(input).some((key) => !allowed.includes(key));
}

export function validateSaleInput(input) {
  const customerCode =
    typeof input?.customerCode === "string" ? input.customerCode.trim() : "";
  const salespersonId =
    typeof input?.salespersonId === "string" ? input.salespersonId.trim() : "";
  const saleDate =
    typeof input?.saleDate === "string" ? input.saleDate.trim() : "";

  const errors = {};
  if (hasUnexpectedSaleFields(input, ["customerCode", "salespersonId", "saleDate"])) {
    errors.form = "Submit only customer, salesperson, and sale date. Numbers, status, stamps, and totals are generated.";
  }
  if (!customerCode) {
    errors.customerCode = "Customer is required.";
  } else if (customerCode.length > 20) {
    errors.customerCode = "Customer code must be 20 characters or fewer.";
  }
  if (!salespersonId) {
    errors.salespersonId = "Salesperson is required.";
  } else if (!/^[A-Za-z0-9_-]{1,20}$/.test(salespersonId)
    && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(salespersonId)) {
    errors.salespersonId = "Choose an available salesperson.";
  }
  if (!isValidSaleDate(saleDate)) {
    errors.saleDate = "Enter a valid sale date.";
  } else if (saleDate > businessDate()) {
    errors.saleDate = "Sale date cannot be in the future.";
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
