export function formatReportMoney(value) {
  if (value === null || value === undefined || value === "") return "-";
  const match = String(value).trim().match(/^([+-]?)(\d+)(?:\.(\d+))?$/);
  if (!match) return "-";
  const fraction = match[3] || "";
  let cents = BigInt(match[2]) * 100n + BigInt(fraction.padEnd(2, "0").slice(0, 2));
  if (fraction.length > 2 && fraction[2] >= "5") cents += 1n;
  return `${match[1] === "-" && cents !== 0n ? "-" : ""}${(cents / 100n).toLocaleString("en-US")}.${String(cents % 100n).padStart(2, "0")}`;
}

export function formatReportStatus(row) {
  if (row?.is_deleted) return "Deleted";
  return row?.separationDate || row?.separation_date ? "Separated" : "Active";
}
