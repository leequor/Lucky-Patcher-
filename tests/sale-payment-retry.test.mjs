import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { saleCents } from "../app/lib/sale-money.mjs";
import * as helpers from "../app/lib/sale-payment-attempt.mjs";
import * as businessTime from "../app/lib/business-time.mjs";

const source = (await readFile(new URL("../app/components/sale-list.js", import.meta.url), "utf8")).replace(/\r\n/g, "\n");
// Execute the actual event handlers, with browser/network boundaries substituted.
// Parsing the component also checks JSX without a Next build or browser.
const { parse } = createRequire(import.meta.url)("next/dist/compiled/babel/parser");
const ast = parse(source, { sourceType: "module", plugins: ["jsx"] });
const body = ast.program.body.find((node) => node.type === "ExportDefaultDeclaration").declaration.body.body;
const handlers = body.filter((node) => node.type === "FunctionDeclaration"
  && ["toggleDetails", "getPaymentAttempt", "rememberPaymentAttempt", "startAddPayment", "submitPayment", "changePaymentValue"].includes(node.id.name))
  .map((node) => source.slice(node.start, node.end)).join("\n");
const payment = {
  paymentDate: "2026-12-01", amount: "0.29", method: "cash", reference: null,
  requestId: "7f4f8d9c-2e9d-4fc7-a4e8-6ca6da871c32",
};

function paymentForm({ pending = payment, balance = "0.29", response, networkError = false, openForm = true } = {}) {
  const key = "hope-sale-payment:S000001";
  const storage = new Map(pending ? [[key, JSON.stringify(pending)]] : []);
  const calls = [];
  const state = {
    ...helpers, ...businessTime, saleCents,
    EMPTY_PAYMENT: { paymentDate: "2026-12-01", amount: "", method: "cash", reference: "" },
    EMPTY_DETAIL: { productCode: "", quantity: "1" },
    expandedSaleId: "S000001", activeSaleRef: { current: "S000001" }, accessToken: "fixture",
    sales: [{ id: "S000001", saleDate: "2026-12-01" }], rights: { add: true },
    balanceAmount: balance, paymentTotalsReady: true, paymentLoading: false,
    paymentValues: {}, paymentAttempt: null, paymentAttemptsRef: { current: new Map() },
    paymentMutating: false, paymentErrors: {}, paymentError: "", notice: "",
    sessionStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: (k) => storage.delete(k) },
    crypto: { randomUUID: () => "7f4f8d9c-2e9d-4fc7-a4e8-6ca6da871c33" },
    window: { confirm: () => true }, router: { replace: (url) => { state.redirect = url; } },
    loadPayments: async () => {}, setReloadKey: () => {},
    fetch: async (url, options) => {
      calls.push({ url, body: JSON.parse(options.body) });
      if (networkError) throw new Error("Connection lost");
      return response ?? Response.json({ success: true, receiptNumber: "OR-000001", replayed: true }, { status: 201 });
    },
  };
  for (const name of ["PaymentValues", "PaymentAttempt", "PaymentErrors", "PaymentError", "PaymentFormOpen", "PaymentMutating", "Notice",
    "ExpandedSaleId", "DetailStatus", "Details", "Payments", "PaymentLoading", "PaymentTotalsReady", "DetailFormOpen", "DetailEditing", "DetailValues", "DetailErrors", "DetailError"]) {
    const key = name[0].toLowerCase() + name.slice(1);
    state[`set${name}`] = (value) => { state[key] = typeof value === "function" ? value(state[key]) : value; };
  }
  const form = runInNewContext(`${handlers}\n({ toggleDetails, startAddPayment, submitPayment, changePaymentValue })`, state);
  if (openForm) form.startAddPayment();
  return { form, state, calls, storage, key };
}

test("uncertain retry posts the original payload even if draft values change", async () => {
  const { form, state, calls } = paymentForm();
  state.paymentValues = { ...state.paymentValues, amount: "0.10", method: "card", reference: "changed" };
  await form.submitPayment({ preventDefault() {} });
  assert.deepEqual(calls.map((call) => call.body), [payment]);
});

test("uncertain retry bypasses a reloaded zero balance and clears only after its receipt", async () => {
  const { form, calls, storage, key, state } = paymentForm({ balance: "0.00" });
  await form.submitPayment({ preventDefault() {} });
  assert.deepEqual(calls.map((call) => call.body), [payment]);
  assert.equal(storage.has(key), false);
  assert.equal(state.paymentAttempt, null);
  assert.match(state.notice, /OR-000001/);
});

test("reopening the sale after a reload discovers its attempt before opening any payment form", async () => {
  const { form, state, calls } = paymentForm({ balance: "0.00", openForm: false });
  state.expandedSaleId = "";
  state.activeSaleRef.current = "";
  await form.toggleDetails({ id: "S000001" });
  assert.equal(state.paymentFormOpen, false);
  assert.equal(state.paymentAttempt.requestId, payment.requestId);
  form.startAddPayment();
  await form.submitPayment({ preventDefault() {} });
  assert.deepEqual(calls[0].body, payment);
});

test("ordinary input stays editable; an uncertain attempt locks every field and survives closing", async () => {
  const { form, state, calls } = paymentForm({ pending: null, networkError: true });
  form.changePaymentValue("amount", "0.29");
  assert.equal(state.paymentValues.amount, "0.29");
  await form.submitPayment({ preventDefault() {} });
  const original = calls[0].body;
  assert.ok(Object.isFrozen(state.paymentAttempt));
  for (const [name, value] of [["amount", "0.10"], ["paymentDate", "2026-12-02"], ["method", "card"], ["reference", "changed"]]) {
    form.changePaymentValue(name, value);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(state.paymentAttempt)), original);
  form.startAddPayment();
  state.balanceAmount = "0.00";
  await form.submitPayment({ preventDefault() {} });
  assert.deepEqual(calls[1].body, original);
});

test("network, malformed, empty, server, auth and transient conflict responses keep the attempt", async () => {
  for (const response of [
    new Response("{", { status: 201 }), Response.json(null, { status: 201 }),
    Response.json({}, { status: 201 }), Response.json({ success: true }, { status: 201 }),
    Response.json({ error: "Unavailable" }, { status: 502 }),
    Response.json({ error: "Login required" }, { status: 401 }),
    Response.json({ error: "Forbidden" }, { status: 403 }),
    Response.json({ error: "Another change conflicted with this sale. Reload and retry with the same payment request ID." }, { status: 409 }),
  ]) {
    const { form, state, storage, key } = paymentForm({ response });
    await form.submitPayment({ preventDefault() {} });
    assert.deepEqual(JSON.parse(storage.get(key)), payment, `HTTP ${response.status}`);
    assert.equal(state.paymentAttempt.requestId, payment.requestId);
  }
});

test("an explicit server rejection releases the attempt for corrected ordinary input", async () => {
  for (const status of [400, 404, 409, 422]) {
    const { form, state, storage, key } = paymentForm({ response: Response.json({ error: "Payment rejected" }, { status }) });
    await form.submitPayment({ preventDefault() {} });
    assert.equal(storage.has(key), false);
    assert.equal(state.paymentAttempt, null);
    form.changePaymentValue("amount", "0.10");
    assert.equal(state.paymentValues.amount, "0.10");
  }
});

test("ordinary invalid or overpaid direct submits cannot POST, including missing totals and a pre-sale date", async () => {
  for (const values of [
    { amount: "" }, { amount: "0" }, { amount: "-1" }, { amount: "0.291" },
    { amount: "1e2" }, { amount: "0.30" }, { amount: "10000000000" },
    { paymentDate: "2026-11-30" }, { method: "invalid" }, { reference: "x".repeat(101) },
  ]) {
    const { form, state, calls } = paymentForm({ pending: null });
    state.paymentValues = { ...payment, ...values };
    await form.submitPayment({ preventDefault() {} });
    assert.equal(calls.length, 0, JSON.stringify(values));
    assert.ok(Object.keys(state.paymentErrors).length);
  }
  const { form, state, calls } = paymentForm({ pending: null });
  state.paymentValues = payment;
  state.paymentTotalsReady = false;
  await form.submitPayment({ preventDefault() {} });
  assert.equal(calls.length, 0);
  assert.match(state.paymentError, /Reload saved totals/);
});

test("new confirmed payments use one new request ID and precise cents; previews do not round user input", async () => {
  const { form, state, calls, storage, key } = paymentForm({ pending: null });
  state.paymentValues = { ...payment, amount: "0.28", requestId: undefined };
  await form.submitPayment({ preventDefault() {} });
  assert.equal(calls[0].body.amount, "0.28");
  assert.equal(calls[0].body.requestId, state.crypto.randomUUID());
  assert.equal(storage.has(key), false);
  assert.equal(helpers.prepareSalePayment({ ...payment, amount: "0.28" }, "0.29", "2026-12-01").remainingBalance, "0.01");
  assert.equal(helpers.prepareSalePayment({ ...payment, amount: "0.01" }, "9999999999.99", "2026-12-01").remainingBalance, "9999999999.98");
  assert.ok(helpers.prepareSalePayment({ ...payment, amount: "0.291" }, "0.29", "2026-12-01").errors.amount);
});

test("attempt recovery validates saved payloads and memory keeps retries when session storage is blocked", async () => {
  for (const saved of [null, "{", "null", "[]", JSON.stringify({ ...payment, requestId: undefined }), JSON.stringify({ ...payment, amount: "0.291" })]) {
    assert.equal(helpers.readSalePaymentAttempt(saved), null);
  }
  const { form, state, calls } = paymentForm({ pending: null, networkError: true });
  state.sessionStorage = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } };
  state.paymentValues = payment;
  await form.submitPayment({ preventDefault() {} });
  form.startAddPayment();
  await form.submitPayment({ preventDefault() {} });
  assert.deepEqual(calls[0].body, calls[1].body);
});

function nodesWhere(node, predicate, matches = []) {
  if (!node || typeof node !== "object") return matches;
  if (predicate(node)) matches.push(node);
  for (const child of Object.values(node)) {
    if (Array.isArray(child)) child.forEach((item) => nodesWhere(item, predicate, matches));
    else if (child && typeof child === "object") nodesWhere(child, predicate, matches);
  }
  return matches;
}

test("actual JSX offers Retry at zero/unavailable balance, locks pending fields and disables invalid ordinary submit", () => {
  const paymentForm = nodesWhere(ast, (node) => node.type === "JSXElement" && node.openingElement.name.name === "form"
    && node.openingElement.attributes.some((attr) => attr.name?.name === "onSubmit" && attr.value.expression.name === "submitPayment"))[0];
  const opener = nodesWhere(ast, (node) => node.type === "JSXExpressionContainer" && node.expression.type === "LogicalExpression"
    && node.expression.right.type === "JSXElement" && node.expression.right.openingElement.attributes.some((attr) =>
      attr.name?.name === "onClick" && attr.value.expression.name === "startAddPayment"))[0].expression.left;
  const visible = (attempt, ready, balance) => Boolean(runInNewContext(source.slice(opener.start, opener.end), {
    rights: { add: true }, sale: { isDeleted: false }, paymentFormOpen: false,
    paymentAttempt: attempt, paymentTotalsReady: ready, paymentLoading: false, balanceAmount: balance, saleCents,
  }));
  assert.equal(visible(payment, true, "0.00"), true);
  assert.equal(visible(payment, false, "0.00"), true);
  assert.equal(visible(null, true, "0.00"), false);
  assert.equal(visible(null, true, "0.29"), true);
  const fields = nodesWhere(paymentForm, (node) => node.type === "JSXOpeningElement" && ["input", "select"].includes(node.name.name));
  assert.equal(fields.length, 4);
  for (const field of fields) {
    const disabled = field.attributes.find((attr) => attr.name?.name === "disabled").value.expression;
    assert.equal(runInNewContext(source.slice(disabled.start, disabled.end), { paymentAttempt: payment, paymentMutating: false }), true);
  }
  const submit = nodesWhere(paymentForm, (node) => node.type === "JSXOpeningElement" && node.name.name === "button"
    && node.attributes.some((attr) => attr.name?.name === "type" && attr.value.value === "submit"))[0];
  const disabled = submit.attributes.find((attr) => attr.name?.name === "disabled").value.expression;
  for (const [values, pending, expected] of [[{ ...payment, amount: "0.30" }, null, true], [payment, null, false], [payment, payment, false]]) {
    assert.equal(runInNewContext(source.slice(disabled.start, disabled.end), {
      busy: false, paymentSubmission: helpers.prepareSalePayment(values, pending ? "0.00" : "0.29", "2026-12-01", pending),
    }), expected);
  }
});
