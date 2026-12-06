export function isValidSaleDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validateSaleDetailInput(input) {
  const productCode =
    typeof input?.productCode === "string" ? input.productCode.trim() : "";
  const quantityText =
    typeof input?.quantity === "string"
      ? input.quantity.trim()
      : typeof input?.quantity === "number"
        ? String(input.quantity)
        : "";
  const errors = {};

  if (!productCode) {
    errors.productCode = "Choose a product.";
  } else if (productCode.length > 20) {
    errors.productCode = "Product code must be 20 characters or fewer.";
  }

  if (!/^\d+$/.test(quantityText) || Number(quantityText) < 1) {
    errors.quantity = "Quantity must be a positive whole number.";
  } else if (!Number.isSafeInteger(Number(quantityText))) {
    errors.quantity = "Quantity is too large.";
  }

  if (Object.keys(errors).length > 0) return { errors };

  return {
    value: {
      productCode,
      quantity: String(Number(quantityText)),
    },
  };
}
