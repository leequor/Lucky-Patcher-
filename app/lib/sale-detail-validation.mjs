import { hasUnexpectedSaleFields } from "./sale-validation.mjs";
export { isValidSaleDate } from "./sale-validation.mjs";

export function normalizeSaleQuantity(value) {
  const [whole, fraction = ""] = value.split(".");
  const trimmedFraction = fraction.replace(/0+$/, "");
  return trimmedFraction ? `${whole}.${trimmedFraction}` : whole;
}

export function validateSaleDetailInput(input) {
  const productCode =
    typeof input?.productCode === "string" ? input.productCode.trim() : "";
  const quantityText =
    typeof input?.quantity === "string"
      ? input.quantity.trim()
      : "";
  const errors = {};
  if (hasUnexpectedSaleFields(input, ["productCode", "quantity"])) {
    errors.form = "Submit only product and quantity. The sale-date price is calculated by the server.";
  }

  if (!productCode) {
    errors.productCode = "Choose a product.";
  } else if (productCode.length > 20) {
    errors.productCode = "Product code must be 20 characters or fewer.";
  }

  if (!/^(?:0|[1-9]\d{0,10})(?:\.\d{1,6})?$/.test(quantityText) || !/[1-9]/.test(quantityText)) {
    errors.quantity = "Enter a positive quantity with up to 11 whole digits and 6 decimal places.";
  }

  if (Object.keys(errors).length > 0) return { errors };

  return {
    value: {
      productCode,
      quantity: normalizeSaleQuantity(quantityText),
    },
  };
}
