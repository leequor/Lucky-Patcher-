export function parseReportParams(searchParams) {
  const rawLimit = searchParams.get("limit") ?? "10";
  const startDate = searchParams.get("startDate") || "";
  const endDate = searchParams.get("endDate") || "";
  const limit = Number(rawLimit);

  if (!/^\d+$/.test(rawLimit) || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    return { error: "Top N must be a whole number from 1 to 100." };
  }
  if (startDate && !isReportDate(startDate)) {
    return { error: "Choose a valid start date." };
  }
  if (endDate && !isReportDate(endDate)) {
    return { error: "Choose a valid end date." };
  }
  if (startDate && endDate && startDate > endDate) {
    return { error: "Start date must be on or before end date." };
  }

  return { filters: { limit, startDate, endDate } };
}

export function isReportDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function aggregateBalances(sales, details, payments) {
  const detailTotals = new Map();
  for (const detail of details || []) {
    detailTotals.set(
      detail.saleno,
      (detailTotals.get(detail.saleno) || 0) +
        Number(detail.quantity) * Number(detail.unitprice),
    );
  }

  const paymentTotals = new Map();
  for (const payment of payments || []) {
    paymentTotals.set(
      payment.saleno,
      (paymentTotals.get(payment.saleno) || 0) + Number(payment.amount),
    );
  }

  const saleRows = (sales || []).map((sale) => {
    const total = detailTotals.get(sale.saleno) || 0;
    const paid = paymentTotals.get(sale.saleno) || 0;
    return {
      transaction: sale.saleno,
      customerCode: sale.custno,
      customerName: sale.customer?.custname || sale.custno,
      saleDate: sale.saledate,
      total,
      paid,
      balance: total - paid,
    };
  });

  const customerRows = new Map();
  for (const sale of saleRows) {
    const current = customerRows.get(sale.customerCode) || {
      customerCode: sale.customerCode,
      customerName: sale.customerName,
      total: 0,
      paid: 0,
      balance: 0,
      saleCount: 0,
    };
    current.total += sale.total;
    current.paid += sale.paid;
    current.balance += sale.balance;
    current.saleCount += 1;
    customerRows.set(sale.customerCode, current);
  }

  return {
    sales: saleRows,
    customers: [...customerRows.values()],
  };
}
