// Local React/browser fixtures only. Every Auth and /api request is intercepted.
// Run: node scripts/test-erp-ui.mjs [public|recovery|shell|payments|reports|all]
// Optional: ERP_UI_URL, ERP_UI_OUTPUT, PLAYWRIGHT_MODULE, ERP_UI_BROWSER.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { REPORTS } from "../app/lib/report-definitions.mjs";
import { reportColumns } from "../app/lib/report-presentation.mjs";
import { parseReportQuery } from "../app/lib/report-query.mjs";
import { ALL_RIGHT_CODES, MODULE_KEYS, buildAccessSession } from "../app/lib/rights-registry.mjs";

if (process.env.NODE_TEST_CONTEXT) {
  const { test } = await import("node:test");
  test("ERP UI browser fixture harness", { skip: "Run node scripts/test-erp-ui.mjs separately against the local production server." }, () => {});
} else {
const base = process.env.ERP_UI_URL || "http://127.0.0.1:3200";
assert(["127.0.0.1", "localhost", "[::1]"].includes(new URL(base).hostname), "Browser fixtures require a local server.");
const output = process.env.ERP_UI_OUTPUT || "C:/Users/nekoc/AppData/Local/Temp/opencode/hope-erp-ui";
const phase = process.argv[2] || "all";
assert(["all", "public", "recovery", "shell", "payments", "reports"].includes(phase), "Unknown test phase.");
const modulePath = process.env.PLAYWRIGHT_MODULE || "C:/Users/nekoc/patchwork-rebuilt/node_modules/playwright/index.mjs";
await mkdir(output, { recursive: true });
const routesByPhase = { public: ["/", "/login", "/register", "/forgot-password", "/reset-password"], recovery: ["/login", "/reset-password"], shell: ["/", "/login", "/users", "/employees", "/reports"], payments: ["/", "/login", "/sales"], reports: ["/", "/login", "/reports"] };
const serverPreflight = [];
try {
  const assets = new Set();
  for (const route of phase === "all" ? [...new Set(Object.values(routesByPhase).flat())] : routesByPhase[phase]) {
    const response = await fetch(new URL(route, base), { redirect: "error", signal: AbortSignal.timeout(10000) });
    serverPreflight.push({ path: route, status: response.status });
    assert.equal(response.status, 200, `Local page ${route} is unavailable before browser checks.`);
    for (const match of (await response.text()).matchAll(/(?:src|href)="(\/_next\/static\/[^\"]+)"/g)) assets.add(match[1]);
  }
  const checks = await Promise.all([...assets].map(async (asset) => {
    const response = await fetch(new URL(asset, base), { redirect: "error", signal: AbortSignal.timeout(10000) });
    await response.body?.cancel();
    return { path: asset, status: response.status, contentType: response.headers.get("content-type") };
  }));
  serverPreflight.push(...checks);
  assert(checks.length > 0, "No local production assets were advertised.");
  assert.deepEqual(checks.filter(({ status }) => status !== 200), [], "Server HTML references missing production assets; refresh the local server/build before browser checks.");
} finally { await writeFile(path.join(output, `server-preflight-${phase}.json`), JSON.stringify({ base, phase, generatedAt: new Date().toISOString(), checks: serverPreflight }, null, 2)); }
const { chromium } = await import(pathToFileURL(modulePath).href);
const browserPath = process.env.ERP_UI_BROWSER || [
  "C:/Users/nekoc/AppData/Local/ms-playwright/chromium-1194/chrome-win/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
].find(existsSync);
assert(browserPath, "Set ERP_UI_BROWSER to an installed Chromium browser.");
const browser = await chromium.launch({ headless: true, executablePath: browserPath });
const results = [];
const artifacts = [path.join(output, `server-preflight-${phase}.json`)];
const diagnostics = [];
const unexpected = [];
const reportEvidence = [];
const now = new Date().toISOString();
const actor = { id: "11111111-1111-4111-8111-111111111111", name: "QA Fixture Owner", email: "owner@example.test", role: "superadmin", account_status: "active", access_version: 1 };
const member = { id: "22222222-2222-4222-8222-222222222222", name: "QA Fixture Member", email: "member@example.test", role: "user", account_status: "active", access_version: 1, empno: null };
const modules = buildAccessSession(actor).modules;
const moduleSwitches = Object.fromEntries(MODULE_KEYS.map((key) => [key, true]));
const user = { id: actor.id, aud: "authenticated", role: "authenticated", email: actor.email, email_confirmed_at: now, app_metadata: { provider: "email", providers: ["email"] }, user_metadata: { name: actor.name }, created_at: now };
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const accessToken = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: actor.id, aud: "authenticated", role: "authenticated", email: user.email, exp: Math.floor(Date.now() / 1000) + 86400, iat: Math.floor(Date.now() / 1000) })}.synthetic-browser-fixture`;
const session = { access_token: accessToken, token_type: "bearer", refresh_token: "synthetic-browser-refresh-token", expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, user };
const employee = { id: "EMP0001", code: "EMP0001", name: "QA Fixture Employee with a deliberately long selection label" };

function reportRows(id, count) {
  return Array.from({ length: count }, (_, index) => {
    const n = String(index + 1).padStart(4, "0");
    if (id === "products") return { code: `P${n}`, description: `Synthetic product ${n} with readable description`, unit: "piece", unitPrice: "1250.50", priceEffectiveDate: "2026-01-01" };
    if (id.startsWith("employees-")) return { employeeCode: `EMP${n}`, firstName: `Fixture ${n}`, lastName: `Employee ${n}`, gender: index % 2 ? "F" : "M", birthDate: "1990-06-15", serviceDate: "2020-01-01", separationDate: index % 3 === 0 && id === "employees-all" ? "2026-06-30" : null, status: index % 3 === 0 && id === "employees-all" ? "Separated" : "Active" };
    if (id === "employee-history") return { id: `history-${n}`, effectiveDate: `202${index % 6}-01-01`, jobCode: `HIST${n}`, jobTitle: `Fixture appointment ${n}`, departmentCode: `D${String(index % 10).padStart(2, "0")}`, departmentName: "Operations and administration", action: index % 2 ? "Promotion" : "Appointment", salary: "45000.00" };
    if (id === "top-customers") return { code: `C${n}`, name: `Synthetic customer ${n}`, saleCount: count - index, revenue: String((count - index) * 1000) + ".00" };
    if (id === "top-products") return { code: `TP${n}`, name: `Synthetic ranked product ${n}`, quantity: String(count - index), revenue: String((count - index) * 1000) + ".00" };
    return { transaction: `S${n}`, saleDate: "2026-03-01", customerCode: `C${n}`, customerName: `Synthetic customer ${n}`, employeeName: "QA Fixture Employee", total: String((count - index) * 1000) + ".00" };
  });
}

async function fixture(width, theme) {
  const context = await browser.newContext({ viewport: { width, height: 1000 }, colorScheme: theme, serviceWorkers: "block", locale: "en-PH" });
  const state = { rejectLogin: false, hrError: false, paymentPosts: [], payments: [], paid: "25.00", balance: "75.00", loseResponses: 0, requests: [], setupRequests: [], passwordUpdates: 0, member: { ...member }, userPatches: [], userRefreshGate: null };
  const sale = () => ({ id: "QA000001", transactionNumber: "QA000001", customerCode: "C0001", customerName: "Synthetic Customer", salespersonId: "EMP0001", salespersonEmployeeNumber: "EMP0001", salespersonName: "QA Fixture Employee", saleDate: "2026-01-01", total: "100.00", paid: state.paid, balance: state.balance, isPaid: state.paid !== "0.00", isDeleted: false, hasActiveDetails: true });
  await context.addInitScript(({ theme }) => { localStorage.setItem("hope-theme", theme); window.__printCalls = 0; window.print = () => { window.__printCalls++; }; }, { theme });
  await context.route("**/*", async (route) => {
    const request = route.request(), url = new URL(request.url());
    const local = url.origin === new URL(base).origin;
    const reply = (data, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": new URL(base).origin }, body: JSON.stringify(data) });
    if (url.pathname.startsWith("/auth/v1/")) {
      state.requests.push({ path: url.pathname, method: request.method(), fixture: true });
      if (url.pathname.endsWith("/token")) return state.rejectLogin ? reply({ error: "invalid_grant", error_description: "Synthetic rejected credentials" }, 400) : reply(session);
      if (url.pathname.endsWith("/user")) { if (request.method() === "PUT") state.passwordUpdates++; return reply(user); }
      if (url.pathname.endsWith("/recover") || url.pathname.endsWith("/logout")) return reply({});
      unexpected.push({ path: url.pathname, reason: "Unmocked Auth endpoint" });
      return reply({ error: "Unexpected Auth fixture request" }, 418);
    }
    if (!local) {
      unexpected.push({ path: `${url.protocol}//${url.hostname}${url.pathname}`, reason: "External network blocked" });
      return route.abort("blockedbyclient");
    }
    if (!url.pathname.startsWith("/api/")) return route.continue();
    const p = url.pathname;
    state.requests.push({ path: p, method: request.method(), query: url.search, fixture: true });
    if (p === "/api/session") return reply({ profile: actor, modules, rights: ALL_RIGHT_CODES });
    if (p === "/api/dashboard") return reply({ summary: { customers: 205, products: 205, openSales: 100, revenue: "125050.00", asOf: now } });
    if (p === "/api/register") return reply({ message: "Synthetic fixture: registration received for Superadmin review." }, 201);
    if (p === "/api/users/setup/verify" || p === "/api/users/setup") {
      const authorizationValid = request.headers().authorization === `Bearer ${accessToken}`;
      state.setupRequests.push({ path: p, method: request.method(), authorizationValid });
      if (!authorizationValid) return reply({ error: "Synthetic fixture: recovery authorization is missing or invalid." }, 401);
      return reply(p.endsWith("/verify") ? { valid: true, passwordChanged: false } : { profile: actor, message: "Password set. Your account is active." });
    }
    if (p === "/api/users") {
      if (state.userRefreshGate) await state.userRefreshGate;
      return reply({ actor, users: [actor, state.member], total: 2, page: 1, pageSize: 25 });
    }
    if (p === `/api/users/${member.id}`) {
      if (request.method() === "PATCH") {
        const payload = request.postDataJSON();
        state.userPatches.push(payload);
        for (const key of ["name", "role", "account_status", "empno"]) if (Object.hasOwn(payload, key)) state.member[key] = payload[key];
        state.member.access_version++;
        return reply({ user: state.member });
      }
      return reply({ user: state.member, modules: moduleSwitches, rights: ALL_RIGHT_CODES });
    }
    if (p === "/api/reports/access") return reply({ reports: REPORTS.map(({ id }) => id) });
    if (p === "/api/reports/employees") return reply({ rows: [employee], page: Number(url.searchParams.get("page") || 1), pageSize: 50, total: 1 });
    if (p === "/api/reports") {
      const parsed = parseReportQuery(url.searchParams);
      if (parsed.error) return reply({ error: parsed.error }, 400);
      const { report, filters } = parsed;
      const count = report.ranking ? filters.limit : 205;
      const rows = reportRows(report.id, count);
      return reply({ report: report.id, title: report.title, filters, total: count, rows: rows.slice((filters.page - 1) * filters.pageSize, filters.page * filters.pageSize), generatedAt: "2026-12-10T12:00:00.000Z", sourceDate: "2026-12-10", salaryVisible: true, ...(report.employee ? { employee } : {}) });
    }
    if (p === "/api/employees/access") return reply({ canViewEmployees: true, canAddEmployees: true, canEditEmployees: true, canDeleteEmployees: true, canRestoreEmployees: true, canViewEmployeeHistory: true, canAddEmployeeHistory: true, canEditEmployeeHistory: true, canDeleteEmployeeHistory: true, canRestoreEmployeeHistory: true });
    if (p === "/api/employees") return state.hrError ? reply({ error: "Synthetic fixture: employee service unavailable. Retry when the connection is restored." }, 503) : reply({ employees: [], total: 0, isAdmin: true });
    if (p === "/api/sales/access") return reply({ canViewSales: true, canAddSales: true, canEditSales: true, canDeleteSales: true, canRestoreSales: true, canViewDetails: true, canAddDetails: true, canEditDetails: true, canDeleteDetails: true, canSeeDeleted: true });
    if (p === "/api/sales/options") return reply({ customers: [{ code: "C0001", name: "Synthetic Customer" }], salespersons: [{ id: "EMP0001", employeeNumber: "EMP0001", name: "QA Fixture Employee" }], products: [{ code: "P0001", description: "Synthetic product", unitPrice: "100.00" }] });
    if (p === "/api/sales") return reply({ sales: [sale()], total: 1 });
    if (p === "/api/sales/QA000001/details") return reply({ details: [{ id: "detail1", productCode: "P0001", productDescription: "Synthetic product", quantity: "1", unitPrice: "100.00", lineTotal: "100.00", isDeleted: false }] });
    if (p === "/api/sales/QA000001/payments") {
      if (request.method() === "POST") {
        const payload = request.postDataJSON();
        state.paymentPosts.push(payload);
        if (!state.payments.some((payment) => payment.requestId === payload.requestId)) {
          state.payments.push({ ...payload, id: "payment1", receiptNumber: "QA-RECEIPT-0001", isDeleted: false, stamp: now, stampAction: "add", stampActor: actor.id });
          state.paid = (Number(state.paid) + Number(payload.amount)).toFixed(2);
          state.balance = (100 - Number(state.paid)).toFixed(2);
        }
        if (state.loseResponses > 0) { state.loseResponses--; return route.abort("failed"); }
        return reply({ success: true, receiptNumber: "QA-RECEIPT-0001", replayed: state.paymentPosts.length > 1 }, 201);
      }
      return reply({ total: "100.00", paid: state.paid, balance: state.balance, sale: sale(), payments: state.payments });
    }
    unexpected.push({ path: p, method: request.method(), reason: "Unmocked local API endpoint" });
    return reply({ error: "Unexpected local fixture request" }, 418);
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on("console", (message) => { if (message.type() === "error") diagnostics.push({ width, theme, type: "console", message: message.text(), url: page.url() }); });
  page.on("pageerror", (error) => diagnostics.push({ width, theme, type: "pageerror", message: error.message, url: page.url() }));
  page.on("dialog", (dialog) => dialog.accept());
  return { context, state, page, width, theme };
}

async function navigate(f, pathname) {
  await f.page.goto(`${base}${pathname}`, { waitUntil: "networkidle" });
  await f.page.locator("h1").first().waitFor();
  if (process.env.ERP_UI_DEBUG) {
    console.log(JSON.stringify({ pathname, body: await f.page.locator("body").innerText(), selects: await f.page.locator("select").evaluateAll((nodes) => nodes.map((node) => ({ label: [...node.labels].map((label) => label.textContent), html: node.outerHTML.slice(0, 300) }))), requests: f.state.requests }));
    await screenshot(f, `debug-${pathname.slice(1) || "home"}`);
  }
}
async function signIn(f) {
  f.state.rejectLogin = false;
  await navigate(f, "/login");
  await f.page.getByLabel("Email", { exact: true }).fill(actor.email);
  await f.page.getByLabel("Password", { exact: true }).fill("Synthetic-only-password");
  await f.page.getByRole("button", { name: "Sign in", exact: true }).click();
  await f.page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
  await f.page.getByRole("region", { name: "Business summary" }).getByRole("link").filter({ hasText: "Active customers" }).locator("strong").filter({ hasText: "205" }).waitFor();
}
async function noOverflow(f, label) {
  const sizes = await f.page.evaluate(() => ({ viewport: document.documentElement.clientWidth, doc: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
  if (sizes.doc > sizes.viewport + 1 || sizes.body > sizes.viewport + 1) {
    const offenders = await f.page.evaluate(() => [...document.querySelectorAll("body *")].map((node) => {
      const r = node.getBoundingClientRect(), css = getComputedStyle(node);
      return { tag: node.tagName, class: node.className, text: node.textContent.slice(0, 110), left: r.left, right: r.right, width: r.width, minWidth: css.minWidth, overflowX: css.overflowX };
    }).filter((node) => node.right > document.documentElement.clientWidth + 1 && node.width > 0).slice(0, 24));
    const file = path.join(output, `overflow-${label.replace(/[^a-z0-9]+/gi, "-")}-${f.width}-${f.theme}.json`);
    const containedAbsoluteProbe = await f.page.evaluate(() => {
      const wrappers = [...document.querySelectorAll(".erp-content .overflow-x-auto")];
      const prior = wrappers.map((node) => node.style.position);
      wrappers.forEach((node) => { node.style.position = "relative"; });
      const result = { viewport: document.documentElement.clientWidth, doc: document.documentElement.scrollWidth, intervention: "Temporary browser-only position:relative on table scroll wrappers" };
      wrappers.forEach((node, index) => { node.style.position = prior[index]; });
      return result;
    });
    await writeFile(file, JSON.stringify({ label, sizes, offenders, containedAbsoluteProbe }, null, 2)); artifacts.push(file);
    await screenshot(f, `overflow-${label.replace(/[^a-z0-9]+/gi, "-")}`);
  }
  assert(sizes.doc <= sizes.viewport + 1 && sizes.body <= sizes.viewport + 1, `${label}: horizontal document overflow ${JSON.stringify(sizes)}`);
  return sizes;
}
async function screenshot(f, label) {
  const target = path.join(output, `${label}-${f.width}-${f.theme}.png`);
  await f.page.screenshot({ path: target, fullPage: true });
  artifacts.push(target);
  return target;
}
async function run(name, fn) {
  try { const detail = await fn(); results.push({ name, status: "pass", detail }); console.log(`PASS ${name}`); }
  catch (error) { results.push({ name, status: "fail", error: error.stack }); console.error(`FAIL ${name}: ${error.message}`); if (process.env.ERP_UI_DEBUG) throw error; }
  await writeFile(path.join(output, `results-${phase}.json`), JSON.stringify({ provenance: "Synthetic Auth/API fixtures against the real local production React app. No hosted proof.", base, phase, results, diagnostics, unexpected, artifacts, reportEvidence }, null, 2));
}

async function publicChecks() {
  for (const theme of ["light", "dark"]) for (const width of [1440, 768, 390]) {
    const f = await fixture(width, theme);
    try {
      for (const pathname of ["/", "/login", "/register", "/forgot-password", "/reset-password"]) await run(`public ${pathname} ${width} ${theme}`, async () => {
        await navigate(f, pathname);
        const sizes = await noOverflow(f, pathname);
        assert.equal(await f.page.locator("html").getAttribute("data-theme"), theme);
        await screenshot(f, `public-${pathname.slice(1) || "home"}`);
        if (pathname === "/login") {
          await f.page.getByLabel("Email", { exact: true }).fill("fixture@example.test");
          await f.page.getByLabel("Password", { exact: true }).fill("Fixture-password");
          await f.page.getByRole("button", { name: "Show password", exact: true }).click();
          assert.equal(await f.page.locator("#login-password").getAttribute("type"), "text");
          await f.page.getByLabel("Remember me on this device").uncheck();
          f.state.rejectLogin = true;
          await f.page.getByRole("button", { name: "Sign in", exact: true }).click();
          await f.page.getByRole("alert").filter({ hasText: "Invalid email or password" }).waitFor();
          assert.equal(await f.page.evaluate(() => localStorage.getItem("hope-remember-session")), "no");
        } else if (pathname === "/register") {
          await f.page.getByLabel("First name", { exact: true }).fill("Synthetic");
          await f.page.getByLabel("Last name", { exact: true }).fill("Fixture");
          await f.page.getByLabel("Email", { exact: true }).fill("fixture@example.test");
          await f.page.getByRole("button", { name: "Create account", exact: true }).click();
          await f.page.getByRole("status").filter({ hasText: "Synthetic fixture: registration received" }).waitFor();
        } else if (pathname === "/forgot-password") {
          await f.page.getByLabel("Email", { exact: true }).fill("fixture@example.test");
          await f.page.getByRole("button", { name: "Send reset link", exact: true }).click();
          await f.page.getByRole("status").filter({ hasText: "If an account exists" }).waitFor();
        } else if (pathname === "/reset-password") await f.page.getByRole("alert").filter({ hasText: "invalid, expired, or already used" }).waitFor();
        await noOverflow(f, `${pathname} feedback`);
        return sizes;
      });
    } finally { await f.context.close(); }
  }
}

async function shellChecks() {
  for (const theme of ["light", "dark"]) for (const width of [1440, 768, 390]) {
    const f = await fixture(width, theme);
    try {
      await signIn(f);
      await run(`shell navigation/dialog keyboard ${width} ${theme}`, async () => {
        await noOverflow(f, "Overview");
        await screenshot(f, "overview");
        await f.page.keyboard.press("Control+k");
        const finder = f.page.getByRole("dialog", { name: "Find a workspace", exact: true });
        await finder.waitFor();
        await f.page.getByLabel("Search your available workspaces").fill("not-a-workspace");
        await finder.getByRole("status").filter({ hasText: "No available workspaces" }).waitFor();
        await f.page.getByLabel("Search your available workspaces").fill("users");
        // The directory's actual label is User management.
        await f.page.getByLabel("Search your available workspaces").fill("User management");
        await finder.getByRole("link", { name: /User management/ }).focus();
        await f.page.keyboard.press("Enter");
        await f.page.getByRole("heading", { name: "User management", exact: true }).waitFor();
        await f.page.getByRole("button", { name: /Edit & rights for member@example.test/ }).waitFor();
        await run(`users primary button contrast ${width} ${theme}`, async () => {
          const colors = await f.page.getByRole("button", { name: "Add user", exact: true }).evaluate((node) => {
            const css = getComputedStyle(node);
            return { foreground: css.color, background: css.backgroundColor };
          });
          const file = path.join(output, `users-primary-colors-${width}-${theme}.json`);
          await writeFile(file, JSON.stringify(colors, null, 2)); artifacts.push(file);
          assert.notEqual(colors.foreground, colors.background, `Add user text has identical foreground/background: ${JSON.stringify(colors)}`);
          return colors;
        });
        await noOverflow(f, "User management");
        const edit = f.page.getByRole("button", { name: /Edit & rights for member@example.test/ });
        await edit.evaluate((node) => { window.__editorOpener = node; });
        await edit.focus(); await f.page.keyboard.press("Enter");
        const dialog = f.page.getByRole("dialog", { name: "Edit account & access", exact: true });
        await dialog.waitFor();
        assert(await dialog.evaluate((node) => node.contains(document.activeElement)), "Native modal should receive focus");
        for (let i = 0; i < 8; i++) { await f.page.keyboard.press("Tab"); assert(await dialog.evaluate((node) => node.contains(document.activeElement)), "Tab escaped the modal"); }
        await noOverflow(f, "User dialog");
        await screenshot(f, "users-editor");
        await f.page.keyboard.press("Escape");
        assert.equal(await dialog.count(), 0);
        try { await f.page.waitForFunction(() => document.activeElement === window.__editorOpener, undefined, { timeout: 1500 }); }
        catch {
          const active = await f.page.evaluate(() => ({ tag: document.activeElement.tagName, text: document.activeElement.textContent.slice(0, 90) }));
          const file = path.join(output, `focus-after-escape-${width}-${theme}.json`);
          await writeFile(file, JSON.stringify({ expected: "Edit & rights opener", actual: active }, null, 2)); artifacts.push(file);
          throw new Error(`Escape should return focus to the opener; actual ${JSON.stringify(active)}`);
        }
        await edit.click();
        await dialog.waitFor();
        await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
        await f.page.waitForFunction(() => document.activeElement === window.__editorOpener);

        await edit.click();
        await dialog.waitFor();
        await dialog.getByLabel("Full name", { exact: true }).fill("QA Fixture Member Updated");
        await dialog.getByRole("button", { name: "Review changes", exact: true }).click();
        await dialog.getByRole("status").filter({ hasText: "Confirm changes to" }).waitFor();
        let releaseRefresh;
        f.state.userRefreshGate = new Promise((resolve) => { releaseRefresh = resolve; });
        try {
          await dialog.getByRole("button", { name: "Confirm & save", exact: true }).click();
          await dialog.waitFor({ state: "detached" });
          await f.page.locator("section[aria-busy='true']").waitFor();
          await f.page.waitForFunction(() => document.activeElement === window.__editorOpener && window.__editorOpener.isConnected);
          await screenshot(f, "users-save-refresh-focus");
        } finally { releaseRefresh(); f.state.userRefreshGate = null; }
        await f.page.locator("section[aria-busy='false']").waitFor();
        assert.equal(f.state.userPatches.length, 1);
        assert.equal(f.state.userPatches[0].name, "QA Fixture Member Updated");
        assert.equal(f.state.userPatches[0].expectedVersion, 1);
        await f.page.waitForFunction(() => document.activeElement === window.__editorOpener);

        const add = f.page.getByRole("button", { name: "Add user", exact: true });
        await add.evaluate((node) => { window.__addOpener = node; });
        await add.click();
        const addDialog = f.page.getByRole("dialog", { name: "Add user", exact: true });
        await addDialog.waitFor();
        await addDialog.getByRole("button", { name: "Cancel", exact: true }).click();
        await f.page.waitForFunction(() => document.activeElement === window.__addOpener);

        const block = f.page.getByRole("button", { name: "Block", exact: true });
        await block.evaluate((node) => { window.__statusOpener = node; });
        await block.click();
        const statusDialog = f.page.getByRole("dialog", { name: "Block account?", exact: true });
        await statusDialog.waitFor();
        await f.page.keyboard.press("Escape");
        await f.page.waitForFunction(() => document.activeElement === window.__statusOpener);
        await block.click(); await statusDialog.waitFor();
        await statusDialog.getByRole("button", { name: "Cancel", exact: true }).click();
        await f.page.waitForFunction(() => document.activeElement === window.__statusOpener);
        await block.click(); await statusDialog.waitFor();
        await statusDialog.getByRole("button", { name: "Confirm block", exact: true }).click();
        await statusDialog.waitFor({ state: "detached" });
        await f.page.getByRole("button", { name: "Unblock", exact: true }).waitFor();
        await f.page.waitForFunction(() => document.activeElement === window.__statusOpener);
        assert.equal(f.state.userPatches.length, 2);
        assert.equal(f.state.userPatches[1].account_status, "blocked");
        assert.equal(f.state.userPatches[1].expectedVersion, 2);
        await noOverflow(f, "User management after save");
        if (width < 1024) {
          await f.page.getByRole("button", { name: "Open navigation", exact: true }).click();
          const menu = f.page.getByRole("dialog", { name: "Hope Inc.", exact: true });
          await menu.waitFor();
          await menu.getByRole("link", { name: "Reports", exact: true }).focus();
          await f.page.keyboard.press("Enter");
        } else await f.page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Reports", exact: true }).click();
        await f.page.getByRole("heading", { name: "Reports", exact: true }).waitFor();
        return { keyboardFinder: true, keyboardEditor: true, focusTrap: true, focusRestored: true, editEscapeCancelSave: true, focusPreservedDuringHeldRefresh: true, addCancel: true, statusEscapeCancelSave: true };
      });
      if (width === 768) await run(`HR error reflow 768 ${theme}`, async () => {
        f.state.hrError = true;
        await navigate(f, "/employees");
        await f.page.getByText("Synthetic fixture: employee service unavailable. Retry when the connection is restored.", { exact: true }).waitFor();
        await noOverflow(f, "HR error");
        await screenshot(f, "hr-error");
      });
    } finally { await f.context.close(); }
  }
  for (const theme of ["light", "dark"]) {
    const f = await fixture(320, theme);
    try {
      await run(`employee selector 320 ${theme}`, async () => {
        await signIn(f); await navigate(f, "/reports");
        await f.page.getByRole("combobox", { name: /^Report/ }).selectOption("employee-history");
        await f.page.getByRole("combobox", { name: /^Employee/ }).locator("option").filter({ hasText: employee.name }).waitFor({ state: "attached" });
        await f.page.getByRole("combobox", { name: /^Employee/ }).selectOption(employee.id);
        const sizes = await noOverflow(f, "320px employee selector");
        await screenshot(f, "report-employee-selector");
        return sizes;
      });
    } finally { await f.context.close(); }
  }
}

async function recoveryChecks() {
  for (const setup of [false, true]) for (const theme of ["light", "dark"]) for (const width of [1440, 768, 390]) {
    const f = await fixture(width, theme);
    try {
      await run(`${setup ? "initial setup" : "password recovery"} ${width} ${theme}`, async () => {
        const query = setup ? `?setup_token=${"q".repeat(43)}` : "";
        const hash = new URLSearchParams({ access_token: accessToken, refresh_token: session.refresh_token, expires_in: "86400", token_type: "bearer", type: "recovery" });
        await navigate(f, `/reset-password${query}#${hash}`);
        await f.page.getByLabel("New password", { exact: true }).waitFor();
        const hashRetained = await f.page.evaluate(() => Boolean(location.hash));
        assert.equal(hashRetained, false, "The installed Auth SDK must consume the fragment before password submission.");
        await noOverflow(f, "Valid recovery form");
        await screenshot(f, setup ? "auth-initial-setup" : "auth-password-recovery");
        await f.page.getByLabel("New password", { exact: true }).fill("Fixture-pass-123");
        await f.page.getByLabel("Confirm new password", { exact: true }).fill("Different-pass-123");
        await f.page.getByRole("button", { name: "Reset password", exact: true }).click();
        await f.page.getByRole("alert").filter({ hasText: "passwords do not match" }).waitFor();
        await f.page.getByLabel("Confirm new password", { exact: true }).fill("Fixture-pass-123");
        await f.page.getByRole("button", { name: "Reset password", exact: true }).click();
        try { await f.page.waitForURL(`${base}/login`, { timeout: 2000 }); }
        catch {
          const file = path.join(output, `recovery-failure-${setup ? "setup" : "ordinary"}-${width}-${theme}.json`);
          const evidence = { setup, hashRetained, setupRequests: f.state.setupRequests, passwordUpdates: f.state.passwordUpdates, alerts: await f.page.getByRole("alert").allTextContents() };
          await writeFile(file, JSON.stringify(evidence, null, 2)); artifacts.push(file);
          throw new Error(`Password completion did not reach sign-in: ${JSON.stringify(evidence)}`);
        }
        if (setup) assert.equal(f.state.setupRequests.filter(({ method, authorizationValid }) => method === "POST" && authorizationValid).length, 1);
        else assert.equal(f.state.passwordUpdates, 1);
        return { hashRetained, setupRequests: f.state.setupRequests, passwordUpdates: f.state.passwordUpdates };
      });
    } finally { await f.context.close(); }
  }
}

async function openPayments(f) {
  await navigate(f, "/sales");
  await f.page.getByRole("button", { name: "View sale QA000001", exact: true }).click();
  await checkPaymentTotals(f, ["100.00", f.state.paid, f.state.balance]);
  assert.match(await f.page.locator(".sale-workspace dl").first().innerText(), /Salesperson\s+QA Fixture Employee\s+EMP0001/);
}

async function checkPaymentTotals(f, values) {
  await f.page.waitForFunction((expected) => {
    const totals = document.querySelector(".sale-payment-totals");
    return totals && [...totals.querySelectorAll("dd")].map((cell) => cell.textContent.trim()).join("|") === expected.join("|");
  }, values);
  assert.deepEqual(await f.page.locator(".sale-payment-totals dt").allTextContents(), ["Sale total", "Paid", "Balance"]);
  assert.deepEqual(await f.page.locator(".sale-payment-totals dd").allTextContents(), values);
}
async function paymentChecks() {
  for (const theme of ["light", "dark"]) {
    const f = await fixture(1440, theme);
    try {
      await run(`payment preview and overpayment ${theme}`, async () => {
        await signIn(f); await openPayments(f);
        await f.page.getByRole("button", { name: "Record payment", exact: true }).click();
        await f.page.getByRole("spinbutton", { name: /^Amount/ }).fill("20");
        await f.page.getByRole("status").filter({ hasText: "Remaining after payment: 55.00" }).waitFor();
        await screenshot(f, "payment-preview");
        await f.page.getByRole("spinbutton", { name: /^Amount/ }).fill("75.01");
        await f.page.getByText("Payment cannot exceed the remaining balance of 75.00.", { exact: true }).waitFor();
        assert(await f.page.getByRole("button", { name: "Record payment", exact: true }).isDisabled());
        assert.equal(f.state.paymentPosts.length, 0);
        await screenshot(f, "payment-overpayment");
        await noOverflow(f, "Sale/payment");
      });
    } finally { await f.context.close(); }
  }
  for (const afterReload of [false, true]) {
    const f = await fixture(1440, "light");
    try {
      await run(`payment lost response unchanged replay at zero${afterReload ? " after reload" : " after refresh"}`, async () => {
        await signIn(f); await openPayments(f);
        await f.page.getByRole("button", { name: "Record payment", exact: true }).click();
        await f.page.getByRole("spinbutton", { name: /^Amount/ }).fill("75");
        await f.page.getByLabel("Reference", { exact: true }).fill("Synthetic retry reference");
        f.state.loseResponses = 1;
        await f.page.getByRole("button", { name: "Record payment", exact: true }).click();
        await f.page.getByRole("alert").filter({ hasText: "Retry the unchanged payment" }).waitFor();
        assert.equal(f.state.balance, "0.00");
        assert.equal(f.state.paymentPosts.length, 1);
        assert(await f.page.getByRole("spinbutton", { name: /^Amount/ }).isDisabled());
        const saved = await f.page.evaluate(() => JSON.parse(sessionStorage.getItem("hope-sale-payment:QA000001")));
        assert.deepEqual(saved, f.state.paymentPosts[0]);
        if (afterReload) { await f.page.reload({ waitUntil: "networkidle" }); await f.page.getByRole("button", { name: "View sale QA000001", exact: true }).click(); }
        else { await f.page.getByRole("button", { name: "Close", exact: true }).click(); await f.page.getByRole("button", { name: "Hide sale QA000001", exact: true }).click(); await f.page.getByRole("button", { name: "View sale QA000001", exact: true }).click(); }
        await checkPaymentTotals(f, ["100.00", "100.00", "0.00"]);
        await f.page.getByRole("button", { name: "Retry payment", exact: true }).click();
        assert.equal(await f.page.getByRole("spinbutton", { name: /^Amount/ }).inputValue(), "75.00");
        assert(await f.page.getByRole("spinbutton", { name: /^Amount/ }).isDisabled());
        await screenshot(f, afterReload ? "payment-retry-reload" : "payment-retry-zero");
        await f.page.getByRole("button", { name: "Retry payment", exact: true }).click();
        await f.page.getByRole("status").filter({ hasText: "Receipt QA-RECEIPT-0001 (previously recorded)" }).waitFor();
        assert.deepEqual(f.state.paymentPosts[0], f.state.paymentPosts[1]);
        assert.equal(f.state.payments.length, 1);
        assert.equal(await f.page.evaluate(() => sessionStorage.getItem("hope-sale-payment:QA000001")), null);
        const receipt = f.page.getByRole("rowheader").filter({ hasText: "QA-RECEIPT-0001" });
        assert.equal(await receipt.count(), 1);
        await receipt.getByText("Active · Record details", { exact: false }).click();
        assert.deepEqual(await receipt.locator("dd").allTextContents(), ["add", actor.id, now]);
        return { requests: f.state.paymentPosts, receiptCount: f.state.payments.length, afterReload };
      });
    } finally { await f.context.close(); }
  }
}

async function reportChecks() {
  for (const theme of ["light", "dark"]) {
    const f = await fixture(1440, theme);
    try {
      await signIn(f); await navigate(f, "/reports");
      for (const report of REPORTS) await run(`complete PDF ${report.id} ${theme}`, async () => {
        await f.page.getByRole("combobox", { name: /^Report/ }).selectOption(report.id);
        if (report.ranking) await f.page.getByLabel("Top N", { exact: true }).fill("100");
        if (report.ranking || report.dates) {
          await f.page.getByLabel("From date", { exact: true }).fill("2020-01-01");
          await f.page.getByLabel("To date", { exact: true }).fill("2026-12-10");
        }
        if (report.employee) {
          await f.page.getByRole("combobox", { name: /^Employee/ }).locator("option").filter({ hasText: employee.name }).waitFor({ state: "attached" });
          await f.page.getByRole("combobox", { name: /^Employee/ }).selectOption(employee.id);
        }
        await f.page.getByRole("button", { name: "Generate report", exact: true }).click();
        const visible = f.page.locator(".report-panel .report-print-area");
        await visible.getByRole("heading", { name: report.title, exact: true }).waitFor();
        const count = report.ranking ? 100 : 205;
        if (!report.ranking) {
          await f.page.getByRole("button", { name: "Next page", exact: true }).click();
          await visible.getByText(/Page 2$/).waitFor();
          assert.equal(await visible.locator("tbody tr").count(), 100);
        }
        await noOverflow(f, `Report ${report.id}`);
        await screenshot(f, `report-${report.id}-screen`);
        const before = await f.page.evaluate(() => window.__printCalls);
        const requestStart = f.state.requests.length;
        await f.page.getByRole("button", { name: "Print / Save as PDF", exact: true }).click();
        await f.page.waitForFunction((value) => window.__printCalls > value, before);
        const exported = f.page.locator(".report-export");
        assert.equal(await exported.locator("tbody tr").count(), count);
        const keys = reportRows(report.id, count).map((row) => row.code || row.employeeCode || row.jobCode || row.transaction);
        const rows = await exported.locator("tbody tr").allTextContents();
        assert.equal(new Set(rows).size, count);
        for (const key of keys) assert.equal(rows.filter((row) => row.includes(key)).length, 1, `${key} absent/duplicated in export`);
        const exportRequests = f.state.requests.slice(requestStart).filter((r) => r.path === "/api/reports");
        assert.deepEqual(exportRequests.map((r) => Number(new URLSearchParams(r.query).get("page"))), report.ranking ? [1] : [1, 2, 3]);
        await f.page.emulateMedia({ media: "print" });
        const printStyles = await f.page.evaluate(() => {
          const hidden = [...document.querySelectorAll(".report-controls, .shell-sidebar, .shell-topbar")].every((node) => node.getClientRects().length === 0);
          const table = document.querySelector(".report-export table");
          return { controlsHidden: hidden, tableFont: getComputedStyle(table).fontSize, headerDisplay: getComputedStyle(table.tHead).display, bodyBackground: getComputedStyle(document.body).backgroundColor, foreground: getComputedStyle(table).color };
        });
        assert(printStyles.controlsHidden, "Print controls or navigation visible");
        assert.equal(printStyles.headerDisplay, "table-header-group");
        assert.equal(printStyles.foreground, "rgb(0, 0, 0)");
        assert.equal(printStyles.bodyBackground, "rgb(255, 255, 255)");
        const pdf = path.join(output, `report-${report.id}-${theme}.pdf`);
        await f.page.pdf({ path: pdf, preferCSSPageSize: true, printBackground: true, tagged: true });
        artifacts.push(pdf);
        reportEvidence.push({ id: report.id, theme, pdf, title: report.title, rows: count, keys, firstKey: keys[0], lastKey: keys.at(-1), fromScreenPage: report.ranking ? 1 : 2, headings: reportColumns(report.id, true).map(({ label }) => label), printStyles, exportRequests: exportRequests.map(({ query }) => query), employee: report.employee ? employee : null, dateContext: Boolean(report.ranking || report.dates) });
        await f.page.emulateMedia({ media: "screen" });
        return { count, fromScreenPage: report.ranking ? 1 : 2, pdf, ...printStyles };
      });
    } finally { await f.context.close(); }
  }
  if (reportEvidence.length) {
    const manifest = path.join(output, "pdf-manifest.json");
    await writeFile(manifest, JSON.stringify(reportEvidence, null, 2));
    const verifier = path.join(output, "verify-pdfs.py");
    await writeFile(verifier, String.raw`import json, pathlib, re, sys
import pymupdf
from PIL import Image, ImageOps, ImageDraw
root = pathlib.Path(sys.argv[1])
reports = json.loads((root / 'pdf-manifest.json').read_text())
evidence = []
tiles = []
for item in reports:
    doc = pymupdf.open(item['pdf'])
    texts = [page.get_text() for page in doc]
    text = '\n'.join(texts)
    assert item['title'] in texts[0], item['pdf'] + ': report title missing'
    assert 'All filtered records' in texts[0], item['pdf'] + ': complete export context missing'
    assert f"{item['rows']} of {item['rows']} records" in texts[0], item['pdf'] + ': record context missing'
    if item['dateContext']:
        assert '2020-01-01 to 2026-12-10 (inclusive)' in texts[0]
    if item['employee']:
        assert item['employee']['code'] in texts[0] and item['employee']['name'] in texts[0]
    for key in item['keys']:
        assert len(re.findall(r'(?<![A-Za-z0-9])' + re.escape(key) + r'(?![A-Za-z0-9])', text)) == 1, item['pdf'] + ': absent/duplicated ' + key
    for forbidden in ['Generate report', 'Find a workspace', 'Previous page', 'Next page', 'Print / Save as PDF', 'Cancel print preparation']:
        assert forbidden not in text, item['pdf'] + ': visible control ' + forbidden
    header = item['headings'][0]
    for index, page in enumerate(doc):
        assert header in texts[index], item['pdf'] + ': table header missing on page ' + str(index + 1)
        assert page.rect.width > page.rect.height, item['pdf'] + ': not landscape'
        for word in page.get_text('words'):
            assert word[0] >= 20 and word[1] >= 20 and word[2] <= page.rect.width - 20 and word[3] <= page.rect.height - 20, item['pdf'] + ': text outside print margin'
    pages = sorted(set([0, min(1, len(doc)-1), len(doc)-1]))
    for index in pages:
        target = root / (pathlib.Path(item['pdf']).stem + f'-page-{index+1}.png')
        doc[index].get_pixmap(matrix=pymupdf.Matrix(1.25, 1.25), alpha=False).save(str(target))
        image = Image.open(target).convert('RGB')
        image.thumbnail((600, 425))
        tile = Image.new('RGB', (620, 455), 'white')
        tile.paste(image, (10, 25))
        ImageDraw.Draw(tile).text((10, 7), f"{item['id']} {item['theme']} page {index+1}/{len(doc)}", fill='black')
        tiles.append(tile)
    evidence.append({'id':item['id'], 'theme':item['theme'], 'pages':len(doc), 'records':item['rows'], 'lastRowOccurrences':1, 'allKeysPresentOnce':True, 'contextPresent':True, 'headersOnEveryPage':True, 'controlsHidden':True, 'landscape':True, 'textWithinMargins':True})
sheet = Image.new('RGB', (620*3, 455*((len(tiles)+2)//3)), '#dedede')
for index, tile in enumerate(tiles): sheet.paste(tile, ((index%3)*620, (index//3)*455))
sheet.save(root / 'pdf-contact-sheet.png')
(root / 'pdf-verification.json').write_text(json.dumps(evidence, indent=2))
print(json.dumps({'pdfs':len(evidence), 'pages':sum(item['pages'] for item in evidence), 'verification':'all row keys once; context; repeated headers; hidden controls; landscape; margins'}))
`);
    await run("PDF file text, repeated headers, margins and raster verification", async () => {
      const check = spawnSync("uv", ["run", "--no-project", "--with", "pymupdf", "--with", "pillow", "python", verifier, output], { encoding: "utf8", timeout: 60000 });
      assert.equal(check.status, 0, check.stdout + check.stderr);
      artifacts.push(manifest, path.join(output, "pdf-verification.json"), path.join(output, "pdf-contact-sheet.png"));
      return check.stdout.trim();
    });
  }
}

try {
  if (["all", "public"].includes(phase)) await publicChecks();
  if (["all", "recovery"].includes(phase)) await recoveryChecks();
  if (["all", "shell"].includes(phase)) await shellChecks();
  if (["all", "payments"].includes(phase)) await paymentChecks();
  if (["all", "reports"].includes(phase)) await reportChecks();
  await run("no unmocked API/external calls or unexpected browser errors", async () => {
    assert.deepEqual(unexpected, []);
    const errors = diagnostics.filter(({ type, message }) => type === "pageerror" || !/^Failed to load resource: (?:the server responded with a status of (?:400|503)|net::ERR_FAILED)/.test(message));
    assert.deepEqual(errors, []);
    return { expectedResourceErrorsFromFixtures: diagnostics.length, unexpectedConsoleErrors: 0, pageErrors: 0, unmatchedRequests: 0 };
  });
} finally {
  await browser.close();
  const file = path.join(output, `results-${phase}.json`);
  await writeFile(file, JSON.stringify({ provenance: "Synthetic Auth/API fixtures against the real local production React app. No hosted authentication, writes, emails, or database proof.", base, browserPath, phase, generatedAt: new Date().toISOString(), passed: results.filter(({ status }) => status === "pass").length, failed: results.filter(({ status }) => status === "fail").length, results, diagnostics, unexpected, artifacts, reportEvidence }, null, 2));
  console.log(`Results: ${file}`);
  if (results.some(({ status }) => status === "fail")) process.exitCode = 1;
}
}
