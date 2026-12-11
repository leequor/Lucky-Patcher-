import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { transform } from "next/dist/build/swc/index.js";

const names = ["user-management", "audit-log-viewer", "sale-list", "department-list", "product-list", "customer-list", "dashboard-summary", "report-list", "employee-list", "price-history", "employee-job-history", "job-list"];
const sources = Object.fromEntries(await Promise.all(names.map(async (name) => [name, await readFile(new URL(`../app/components/${name}.js`, import.meta.url), "utf8")])));

test("all timestamp UI components compile and use the shared business time module", async () => {
  for (const [name, source] of Object.entries(sources)) {
    assert.match(source, /from "\.\.\/lib\/business-time\.mjs"/, name);
    assert.doesNotMatch(source, /new Date\(|toLocaleDateString\(|toLocaleTimeString\(/, name);
    await transform(source, { filename: `${name}.js`, jsc: { parser: { syntax: "ecmascript", jsx: true }, target: "es2022" }, module: { type: "commonjs" } });
  }
});

test("date defaults, date ceilings and account separation share the Manila calendar", () => {
  const sale = sources["sale-list"];
  assert.equal((sale.match(/(?:saleDate|paymentDate): businessDate\(\)/g) || []).length, 4);
  assert.equal((sale.match(/max=\{businessDate\(\)\}/g) || []).length, 2);
  assert.equal((sources["user-management"].match(/user\.separation_date <= businessDate\(\)/g) || []).length, 2);
  assert.match(sale, /\{sale\.saleDate\}/);
  assert.match(sale, /\{payment\.paymentDate\}/);
});

test("all visible event stamps are formatted while raw audit identity and restore detection remain intact", () => {
  for (const [name, value] of [["user-management", "user.created_at"], ["user-management", "user.approved_at"], ["sale-list", "sale.stamp"], ["sale-list", "detail.stamp"], ["sale-list", "payment.stamp"], ["dashboard-summary", "summary.asOf"], ["report-list", "result.generatedAt"]]) {
    assert.ok(sources[name].includes(`{formatTimestamp(${value})}`), `${name}: ${value}`);
  }
  assert.equal((sources["audit-log-viewer"].match(/\{formatTimestamp\(entry\.createdAt\)\}/g) || []).length, 2);
  assert.match(sources["audit-log-viewer"], /dateTime=\{entry\.createdAt\}/);
  for (const [name, value] of [["department-list", "department"], ["product-list", "product"], ["customer-list", "customer"], ["employee-list", "employee"], ["price-history", "price"], ["employee-job-history", "row"], ["job-list", "job"]]) {
    assert.ok(sources[name].includes(`{formatStamp(${value}.stamp)}`), name);
  }
  assert.ok(sources["product-list"].includes('i.test(product.stamp || "")'));
});
