// Opt-in hosted smoke. Password login is the only Auth action; no writes/mail.
// Primary provisions FOUR controlled QA identities, never the selected owner.
// ERP_HOSTED_ACCOUNTS = absolute private JSON path, outside this checkout:
// {qaOnly:true,projectRef:"yzdkyfdbgjyzfupmsjbx",anonKey:"<public anon key>",
//  accounts:{superadmin:{id,email,password},admin:{id,email,password},
//            user:{id,email,password},blocked:{id,email,password,role:"user"}}}
// blocked.role may be "admin" instead. No service key, JWT or owner credential.
// Primary runs ONLY after deployment/import readiness; workers stay offline:
// node scripts/test-erp-hosted.mjs --run
// Optional ERP_HOSTED_OUTPUT: directory for a unique, sanitized receipt.
// --self-check is entirely offline; no accounts file/network/artifact access.

if (process.env.NODE_TEST_CONTEXT) {
  const { test } = await import('node:test');
  test('ERP hosted Auth/API/RLS infrastructure smoke', {
    skip: 'Run scripts/test-erp-hosted.mjs --run only after the primary supplies private QA accounts and the deployed import is ready.',
  }, () => {});
} else if (!['--run', '--self-check'].includes(process.argv[2]) || process.argv.length !== 3) {
  console.log('Usage: node scripts/test-erp-hosted.mjs --run|--self-check');
  if (process.argv[2] && process.argv[2] !== '--help') process.exitCode = 1;
} else {
  const { isAbsolute, relative, resolve, join, sep } = await import('node:path');
  const { REPORTS, BALANCE_REPORTS } = await import('../app/lib/report-definitions.mjs');
  const { MAX_PAGE_SIZE } = await import('../app/lib/list-query.mjs');
  const { buildAccessSession } = await import('../app/lib/rights-registry.mjs');
  const { saleCents, saleMoney } = await import('../app/lib/sale-money.mjs');
  const APP = 'https://patchwork-production.vercel.app';
  const REF = 'yzdkyfdbgjyzfupmsjbx';
  const SUPABASE = `https://${REF}.supabase.co`;
  const SOURCE_SHA256 = '6ba15033ea860bcf6fd7ee0a94f059730b623237426f9de5066b470cfdabd7f7';
  const reference = { customers: 82, products: 57, employees: 32, sales: 124, revenue: '688935.47', paid: '665326.58', balance: '23608.89' };
  const labels = ['superadmin', 'admin', 'user', 'blocked'];
  const userRights = ['products.view', 'reports.view', 'reports.productMaster'];
  const reports = [...REPORTS, ...BALANCE_REPORTS];
  const readRPCs = new Set(['erp_has_right', 'erp_report_permissions', 'erp_report_employee_options', 'erp_report_data',
    'erp_dashboard_summary', 'erp_sales_list', 'erp_sale_snapshot', 'erp_catalogue_list', 'erp_list_employees', 'erp_list_employee_history']);
  const readTables = new Set(['users', 'audit_log', 'product', 'sale', 'jobhistory', 'employee_job_history',
    'erp_report_employee_records', 'erp_report_sale_totals', 'payment_balance']);
  const protectedPaths = ['/api/products', '/api/customers', '/api/employees', '/api/departments', '/api/jobs',
    '/api/sales', '/api/reports?report=products', '/api/users', '/api/audit', '/api/dashboard'];
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  class SmokeFailure extends Error { constructor(code, status) { super(code); this.code = code; this.status = status; } }
  const need = (condition, code = 'contract-mismatch', status) => { if (!condition) throw new SmokeFailure(code, status); };
  const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
  const sorted = (values) => [...values].sort();
  const decode = (token) => { try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url')); } catch { return null; } };

  function guard(url, method) {
    need(!url.username && !url.password && !url.hash && url.protocol === 'https:', 'target-not-allowed');
    if (url.origin === APP) {
      need(method === 'GET' && (['/', '/login', '/register', '/forgot-password', '/reset-password'].includes(url.pathname)
        || /^\/api\/(?:session|health\/supabase|dashboard|audit|customers|products|employees|departments|jobs|sales|reports)(?:\/.*)?$/.test(url.pathname)
        || /^\/api\/users(?:\/[0-9a-f-]{36})?$/.test(url.pathname)), 'request-not-read-only');
      return;
    }
    need(url.origin === SUPABASE, 'target-not-allowed');
    if (url.pathname === '/auth/v1/token') {
      need(method === 'POST' && url.search === '?grant_type=password', 'auth-operation-not-allowed');
      return;
    }
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      need(method === 'POST' && readRPCs.has(url.pathname.slice('/rest/v1/rpc/'.length)), 'rpc-not-read-only');
    } else need(method === 'GET' && readTables.has(url.pathname.slice('/rest/v1/'.length)) && url.pathname.startsWith('/rest/v1/'), 'rest-operation-not-allowed');
  }

  function validateFixture(fixture) {
    need(fixture?.qaOnly === true && fixture.projectRef === REF && fixture.accounts && typeof fixture.anonKey === 'string', 'invalid-qa-fixture');
    need(Object.keys(fixture).every((key) => ['qaOnly', 'projectRef', 'anonKey', 'accounts'].includes(key)), 'unsupported-fixture-field');
    const key = decode(fixture.anonKey);
    need(fixture.anonKey.length <= 4096 && (/^sb_publishable_[A-Za-z0-9_-]+$/.test(fixture.anonKey)
      || key?.role === 'anon' && key.ref === REF), 'public-anon-key-required');
    need(same(sorted(Object.keys(fixture.accounts)), sorted(labels)), 'four-qa-accounts-required');
    const ids = new Set(), emails = new Set();
    for (const label of labels) {
      const account = fixture.accounts[label];
      need(account && Object.keys(account).every((field) => ['id', 'email', 'password', 'role'].includes(field))
        && typeof account.id === 'string' && uuid.test(account.id)
        && typeof account.email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(account.email)
        && typeof account.password === 'string' && account.password.length >= 8 && account.password.length <= 128, 'invalid-qa-account');
      need(account.role === undefined || account.role === (label === 'blocked' ? 'user' : label)
        || label === 'blocked' && account.role === 'admin', 'unexpected-qa-role');
      ids.add(account.id.toLowerCase()); emails.add(account.email.toLowerCase());
    }
    need(ids.size === 4 && emails.size === 4, 'distinct-qa-accounts-required');
  }

  function cents(value) {
    const text = String(value);
    const valueCents = saleCents(text.replace(/^-/, ''));
    need(/^-?(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(text) && valueCents !== null, 'invalid-money-contract');
    return text.startsWith('-') ? -valueCents : valueCents;
  }
  const money = (value) => `${value < 0 ? '-' : ''}${saleMoney(Math.abs(value))}`;
  function totals(rows) {
    const result = { revenue: 0, paid: 0, balance: 0 };
    for (const row of rows) {
      const total = cents(row.total), paid = cents(row.paid), balance = cents(row.balance);
      need(total >= 0 && paid >= 0 && total - paid === balance, 'sale-totals-disagree');
      result.revenue += total; result.paid += paid; result.balance += balance;
    }
    const formatted = Object.fromEntries(Object.entries(result).map(([key, value]) => [key, money(value)]));
    need(['revenue', 'paid', 'balance'].every((key) => formatted[key] === reference[key]), 'reference-totals-disagree');
    return formatted;
  }
  function safeDetails(value = {}) {
    const result = {};
    for (const key of ['httpStatus', 'records', 'pages', 'customers', 'products', 'employees', 'sales', 'rights']) {
      if (Number.isSafeInteger(value[key]) && value[key] >= 0) result[key] = value[key];
    }
    for (const key of ['revenue', 'paid', 'balance']) if (typeof value[key] === 'string' && /^-?\d+\.\d{2}$/.test(value[key])) result[key] = value[key];
    if (typeof value.hasSalary === 'boolean') result.hasSalary = value.hasSalary;
    return result;
  }

  async function pages(load, field, key, expected = reference.sales, pageSize = 100) {
    const rows = [], seen = new Set();
    for (let page = 1; page <= Math.ceil(expected / pageSize); page++) {
      const { status, data } = await load(page);
      need(status === 200, 'expected-http-200', status);
      need(data?.total === expected && Array.isArray(data[field])
        && data[field].length === Math.min(pageSize, expected - rows.length), 'reference-pagination-mismatch');
      for (const row of data[field]) {
        need(typeof row?.[key] === 'string' && !seen.has(row[key]), 'reference-key-missing-or-duplicated');
        seen.add(row[key]); rows.push(row);
      }
    }
    return rows;
  }

  async function main() {
    // No env file, provider configuration, account file or network is read above.
    need(isAbsolute(process.env.ERP_HOSTED_ACCOUNTS || ''), 'private-accounts-path-required');
    const { readFile, realpath, mkdir, writeFile } = await import('node:fs/promises');
    const { createHash, randomUUID } = await import('node:crypto');
    let fixture;
    try {
      const input = await realpath(process.env.ERP_HOSTED_ACCOUNTS);
      const within = relative(await realpath(new URL('../', import.meta.url)), input);
      need(within === '..' || within.startsWith(`..${sep}`) || isAbsolute(within), 'accounts-must-be-outside-checkout');
      fixture = JSON.parse(await readFile(input, 'utf8'));
    } catch (failure) { throw failure instanceof SmokeFailure ? failure : new SmokeFailure('private-accounts-unreadable'); }
    validateFixture(fixture);
    const directory = join(resolve(process.env.ERP_HOSTED_OUTPUT || 'C:/Users/nekoc/AppData/Local/Temp/opencode/hope-erp-hosted'), `run-${randomUUID()}`);
    const receipt = { formatVersion: 1, origin: APP, projectRef: REF, sourceSha256: SOURCE_SHA256, reference,
      startedAt: new Date().toISOString(), scope: 'Real QA password login and read-only deployed API/REST/RPC checks; no business mutation, recovery, approval or email action.',
      limitation: 'Four controlled QA identities only. Role hierarchy is checked by reads and effective rights; no mutation acceptance or report-only history salary-redaction claim.',
      checks: [] };
    receipt.harnessSha256 = createHash('sha256').update(await readFile(new URL(import.meta.url))).digest('hex');
    const tokens = new Map();
    const deadline = AbortSignal.timeout(360000);
    let requests = 0;
    async function request(origin, pathname, { label, body, html = false } = {}) {
      const url = new URL(pathname, origin), method = body === undefined ? 'GET' : 'POST';
      guard(url, method);
      need(++requests <= 200, 'request-budget-exceeded');
      const headers = { Accept: html ? 'text/html' : 'application/json' };
      if (origin === SUPABASE) headers.apikey = fixture.anonKey;
      if (origin === SUPABASE && !label && decode(fixture.anonKey)?.role === 'anon') headers.Authorization = `Bearer ${fixture.anonKey}`;
      if (label) { need(tokens.has(label), 'verified-qa-session-required'); headers.Authorization = `Bearer ${tokens.get(label)}`; }
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      let response;
      try { response = await fetch(url, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }), redirect: 'error',
        cache: 'no-store', signal: AbortSignal.any([deadline, AbortSignal.timeout(10000)]) }); }
      catch { throw new SmokeFailure(deadline.aborted ? 'run-deadline-exceeded' : 'transport-or-redirect-failure'); }
      if (html) { await response.body?.cancel(); return { status: response.status, headers: response.headers }; }
      let data;
      try { const text = await response.text(); need(text.length <= 2_000_000, 'response-too-large'); data = JSON.parse(text); }
      catch (failure) { throw failure instanceof SmokeFailure ? failure : new SmokeFailure('invalid-json-response', response.status); }
      return { status: response.status, data };
    }
    const api = (pathname, label) => request(APP, pathname, { label });
    const rpc = (name, body = {}, label) => request(SUPABASE, `/rest/v1/rpc/${name}`, { label, body });
    const rest = (table, params, label) => request(SUPABASE, `/rest/v1/${table}?${new URLSearchParams({ ...params, limit: '1' })}`, { label });
    const ok = (response) => { need(response.status === 200, 'expected-http-200', response.status); return response.data; };
    const denied = (response, sql = false, statuses = [403]) => {
      need(statuses.includes(response.status) && (sql ? response.data?.code === '42501' : typeof response.data?.error === 'string'), 'permission-denial-not-proved', response.status);
      return { httpStatus: response.status };
    };
    async function check(name, action) {
      const result = { name, status: 'fail' };
      try { Object.assign(result, safeDetails(await action())); result.status = 'pass'; }
      catch (failure) {
        result.reason = failure instanceof SmokeFailure ? failure.code : 'unexpected-check-exception';
        if (Number.isSafeInteger(failure?.status)) result.httpStatus = failure.status;
      }
      receipt.checks.push(result);
      console.log(`${result.status.toUpperCase()} ${name}${result.reason ? ` (${result.reason})` : ''}`);
      return result.status === 'pass';
    }
    const reportInput = (id, employeeId = 'QA_NO_MATCH', offset = 0) => ({ p_report: id, p_employee_id: employeeId, p_top_n: 100, p_page_size: 100, p_offset: offset });
    let employeeId, saleId;
    try {
      await check('public pages and security headers', async () => {
        for (const pathname of ['/', '/login', '/register', '/forgot-password', '/reset-password']) {
          const response = await request(APP, pathname, { html: true });
          need(response.status === 200, 'public-page-unavailable', response.status);
          need(response.headers.get('x-frame-options') === 'DENY' && response.headers.get('x-content-type-options') === 'nosniff'
            && response.headers.get('referrer-policy') === 'no-referrer'
            && response.headers.get('content-security-policy')?.includes("frame-ancestors 'none'"), 'security-headers-missing');
        }
        return { httpStatus: 200, pages: 5 };
      });
      await check('public Supabase health', async () => { need(ok(await api('/api/health/supabase'))?.status === 'connected', 'supabase-health-not-connected'); return { httpStatus: 200 }; });
      for (const pathname of ['/api/session', ...protectedPaths]) await check(`anonymous API ${pathname.split('?')[0]}`, async () => denied(await api(pathname), false, [401, 403]));
      await check('anonymous report RPC denied', async () => denied(await rpc('erp_report_data', reportInput('products')), true, [401, 403]));

      for (const label of labels) {
        const verified = await check(`${label} real Auth and session rights`, async () => {
          const account = fixture.accounts[label];
          const login = ok(await request(SUPABASE, '/auth/v1/token?grant_type=password', { body: { email: account.email, password: account.password } }));
          account.password = undefined;
          const claims = decode(login?.access_token || '');
          need(login?.user?.id === account.id && typeof login.access_token === 'string'
            && claims?.sub === account.id && claims.role === 'authenticated' && claims.iss === `${SUPABASE}/auth/v1`
            && claims.exp > Date.now() / 1000, 'real-qa-token-not-verified');
          tokens.set(label, login.access_token);
          const data = ok(await api('/api/session', label));
          const role = label === 'blocked' ? account.role || 'user' : label;
          const status = label === 'blocked' ? 'blocked' : 'active';
          const expected = buildAccessSession({ id: account.id, role, account_status: status }, label === 'user' ? userRights : [], { products: true, reports: true });
          need(data?.profile?.id === account.id && data.profile.role === role && data.profile.account_status === status, 'qa-profile-mismatch');
          need(Array.isArray(data.rights) && same(sorted(data.rights), sorted(expected.rights))
            && data.canManageUsers === expected.canManageUsers
            && data.modules && same(sorted(Object.keys(data.modules)), sorted(Object.keys(expected.modules)))
            && Object.entries(expected.modules).every(([key, value]) => data.modules[key] === value), 'effective-session-rights-mismatch');
          return { httpStatus: 200, rights: data.rights.length };
        });
        if (!verified) { receipt.incomplete = true; return; }
      }

      for (const pathname of protectedPaths) await check(`blocked JWT API ${pathname.split('?')[0]}`, async () => denied(await api(pathname, 'blocked')));
      for (const label of labels) for (const code of ['users.manage', 'audit.view', 'products.view', 'sales.view', 'hr.jhView']) {
        await check(`${label} SQL right ${code}`, async () => {
          const expected = label === 'superadmin' || label === 'admin' && code !== 'audit.view' || label === 'user' && code === 'products.view';
          need(ok(await rpc('erp_has_right', { p_code: code }, label)) === expected, 'sql-right-mismatch');
          return { httpStatus: 200 };
        });
      }
      for (const label of ['superadmin', 'admin']) await check(`${label} report catalogue`, async () => {
        const data = ok(await api('/api/reports/access', label));
        need(data.canViewReports === true && Array.isArray(data.reports) && same(sorted(data.reports), sorted(REPORTS.map(({ id }) => id))), 'report-catalogue-mismatch');
        return { httpStatus: 200, records: data.reports.length };
      });
      await check('user only assigned product report', async () => {
        const data = ok(await api('/api/reports/access', 'user'));
        need(data.canViewReports === true && same(data.reports, ['products']), 'report-catalogue-mismatch');
        const permissions = ok(await rpc('erp_report_permissions', {}, 'user'));
        need(permissions?.['reports.view'] === true && permissions['reports.productMaster'] === true
          && Object.entries(permissions).every(([key, value]) => ['reports.view', 'reports.productMaster'].includes(key) ? value === true : value === false), 'sql-report-rights-mismatch');
        return { httpStatus: 200, records: 1 };
      });

      for (const label of ['superadmin', 'admin']) await check(`${label} dashboard reference totals`, async () => {
        const summary = ok(await api('/api/dashboard', label))?.summary;
        const sql = ok(await rpc('erp_dashboard_summary', {}, label));
        for (const value of [summary, sql]) need(value?.customers === reference.customers && value.products === reference.products
          && value.sales === reference.sales && cents(value.revenue) === cents(reference.revenue)
          && cents(value.collected) === cents(reference.paid) && cents(value.balance) === cents(reference.balance), 'dashboard-reference-mismatch');
        return { httpStatus: 200, customers: summary.customers, products: summary.products, sales: summary.sales,
          revenue: reference.revenue, paid: reference.paid, balance: reference.balance };
      });
      for (const [pathname, field, expected] of [['customers', 'customers', 82], ['products', 'products', 57], ['employees', 'employees', 32]]) {
        await check(`admin imported ${pathname} count`, async () => {
          const size = pathname === 'employees' ? 100 : MAX_PAGE_SIZE;
          const rows = await pages((page) => api(`/api/${pathname}?page=${page}&pageSize=${size}&status=active`, 'admin'), field, 'id', expected, size);
          if (pathname === 'employees') { employeeId = rows[0]?.id; need(/^[A-Za-z0-9_-]{1,20}$/.test(employeeId || ''), 'employee-reference-unavailable'); }
          return { httpStatus: 200, records: rows.length, pages: Math.ceil(expected / size) };
        });
      }
      const salesSources = [
        ['sales API', (page) => api(`/api/sales?page=${page}&pageSize=100&status=active`, 'admin'), 'sales', 'id'],
        ['sales RPC', (page) => rpc('erp_sales_list', { p_page: page, p_page_size: 100 }, 'admin'), 'sales', 'id'],
        ['balance report API', (page) => api(`/api/reports?report=balances-transactions&page=${page}&pageSize=100`, 'admin'), 'rows', 'transaction'],
        ['balance report RPC', (page) => rpc('erp_report_data', reportInput('balances-transactions', null, (page - 1) * 100), 'admin'), 'rows', 'transaction'],
      ];
      for (const [name, load, field, key] of salesSources) await check(`admin reference reconciliation ${name}`, async () => {
        const rows = await pages(load, field, key);
        saleId ||= rows[0][key];
        return { httpStatus: 200, records: rows.length, pages: 2, ...totals(rows) };
      });
      await check('admin sale snapshot reconciles persisted lines and payments', async () => {
        need(typeof saleId === 'string', 'sale-reference-unavailable');
        const snapshot = ok(await rpc('erp_sale_snapshot', { p_saleno: saleId }, 'admin'));
        need(Array.isArray(snapshot.details) && Array.isArray(snapshot.payments), 'snapshot-contract-mismatch');
        need(snapshot.details.reduce((sum, row) => sum + cents(row.lineTotal), 0) === cents(snapshot.total)
          && snapshot.payments.reduce((sum, row) => sum + cents(row.amount), 0) === cents(snapshot.paid)
          && cents(snapshot.total) - cents(snapshot.paid) === cents(snapshot.balance), 'snapshot-totals-disagree');
        const apiSnapshot = ok(await api(`/api/sales/${encodeURIComponent(saleId)}/payments`, 'admin'));
        need(['total', 'paid', 'balance'].every((key) => cents(apiSnapshot[key]) === cents(snapshot[key])), 'snapshot-api-rpc-disagree');
        return { httpStatus: 200, records: snapshot.details.length };
      });
      for (const report of REPORTS) await check(`admin report ${report.id}`, async () => {
        const data = ok(await api(`/api/reports?${new URLSearchParams({ report: report.id, limit: '100', ...(report.employee ? { employeeId: employeeId || 'QA_NO_MATCH' } : {}) })}`, 'admin'));
        need(data.report === report.id && Array.isArray(data.rows) && Number.isSafeInteger(data.total)
          && data.rows.length === Math.min(100, data.total), 'report-contract-mismatch');
        if (report.id === 'products') need(data.total === reference.products, 'product-report-count-mismatch');
        if (report.id === 'employees-all') need(data.total === reference.employees, 'employee-report-count-mismatch');
        if (report.employee) need(data.salaryVisible === true && data.rows.every((row) => Object.hasOwn(row, 'salary')), 'admin-salary-projection-mismatch');
        return { httpStatus: 200, records: data.total, ...(report.employee ? { hasSalary: data.salaryVisible } : {}) };
      });

      await check('user product API and report agree', async () => {
        const products = await pages((page) => api(`/api/products?page=${page}&pageSize=${MAX_PAGE_SIZE}`, 'user'), 'products', 'id', reference.products, MAX_PAGE_SIZE);
        const report = ok(await api('/api/reports?report=products', 'user'));
        const sql = ok(await rpc('erp_report_data', reportInput('products'), 'user'));
        need(products.length === reference.products && report.total === reference.products && sql.total === reference.products && report.salaryVisible === false
          && sql.salaryVisible === false && [report.rows, sql.rows].every((rows) => Array.isArray(rows) && rows.length === reference.products
            && same(sorted(rows.map((row) => row.code)), sorted(products.map((row) => row.id)))
            && rows.every((row) => !Object.hasOwn(row, 'salary'))), 'assigned-product-scope-mismatch');
        return { httpStatus: 200, records: 57, hasSalary: false };
      });
      await check('user dashboard omits unassigned metrics', async () => {
        const summary = ok(await api('/api/dashboard', 'user'))?.summary;
        need(summary?.products === 57 && ['customers', 'sales', 'openSales', 'revenue', 'collected', 'balance'].every((key) => summary[key] === null), 'dashboard-scope-leak');
        return { httpStatus: 200, products: 57 };
      });
      for (const pathname of ['/api/customers', '/api/employees', '/api/departments', '/api/jobs', '/api/sales', '/api/users', '/api/audit', '/api/reports/employees']) {
        await check(`user unassigned API ${pathname}`, async () => denied(await api(pathname, 'user')));
      }
      for (const report of reports.filter(({ id }) => id !== 'products')) {
        await check(`user denied report API ${report.id}`, async () => denied(await api(`/api/reports?${new URLSearchParams({ report: report.id, employeeId: employeeId || 'QA_NO_MATCH' })}`, 'user')));
        await check(`user denied report RPC ${report.id}`, async () => denied(await rpc('erp_report_data', reportInput(report.id, employeeId), 'user'), true));
      }
      await check('user history API denies salary', async () => denied(await api(`/api/employees/${encodeURIComponent(employeeId || 'QA_NO_MATCH')}/history`, 'user')));
      await check('user history RPC denies salary', async () => denied(await rpc('erp_list_employee_history', { p_employee_id: employeeId || 'QA_NO_MATCH' }, 'user'), true));
      await check('user employee report selector RPC denied', async () => denied(await rpc('erp_report_employee_options', {}, 'user'), true));

      for (const [name, body] of [['erp_sales_list', {}], ['erp_dashboard_summary', {}], ['erp_report_data', reportInput('products')], ['erp_catalogue_list', { p_entity: 'product' }]]) {
        await check(`blocked JWT SQL denial ${name}`, async () => denied(await rpc(name, body, 'blocked'), true));
      }
      for (const label of labels) for (const [table, select] of [['jobhistory', 'salary'], ['employee_job_history', 'salary'], ['erp_report_sale_totals', 'saleno'], ['erp_report_employee_records', 'id'], ['payment_balance', 'saleno']]) {
        await check(`${label} private REST ${table}`, async () => denied(await rest(table, { select }, label), true));
      }
      for (const label of ['user', 'blocked']) for (const [table, select] of [['sale', 'saleno'], ['audit_log', 'id']]) {
        await check(`${label} RLS hides ${table}`, async () => { const data = ok(await rest(table, { select }, label)); need(Array.isArray(data) && data.length === 0, 'rls-row-leak'); return { httpStatus: 200, records: 0 }; });
      }
      await check('admin RLS hides superadmin profiles', async () => {
        const data = ok(await rest('users', { select: 'id,role', id: `eq.${fixture.accounts.superadmin.id}` }, 'admin'));
        need(Array.isArray(data) && data.length === 0, 'superadmin-profile-leak');
        return { httpStatus: 200, records: 0 };
      });
      await check('admin audit API denied', async () => denied(await api('/api/audit', 'admin')));
      await check('admin audit REST filtered', async () => { const data = ok(await rest('audit_log', { select: 'id' }, 'admin')); need(Array.isArray(data) && data.length === 0, 'audit-row-leak'); return { httpStatus: 200, records: 0 }; });
      await check('admin account directory excludes superadmins', async () => {
        const data = ok(await api('/api/users?pageSize=50', 'admin'));
        need(data.actor?.role === 'admin' && Array.isArray(data.users) && data.users.every((row) => row.role !== 'superadmin'), 'account-hierarchy-mismatch');
        return { httpStatus: 200 };
      });
      for (const target of ['superadmin', 'admin']) await check(`admin cannot manage ${target} account`, async () => denied(await api(`/api/users/${fixture.accounts[target].id}`, 'admin'), false, [404]));
      await check('admin can read controlled user access', async () => { need(ok(await api(`/api/users/${fixture.accounts.user.id}`, 'admin'))?.user?.role === 'user', 'account-hierarchy-mismatch'); return { httpStatus: 200 }; });
      for (const target of ['admin', 'user', 'blocked']) await check(`superadmin can read controlled ${target} access`, async () => {
        need(ok(await api(`/api/users/${fixture.accounts[target].id}`, 'superadmin'))?.user?.id === fixture.accounts[target].id, 'account-hierarchy-mismatch');
        return { httpStatus: 200 };
      });
      await check('superadmin audit API authorized', async () => { need(Array.isArray(ok(await api('/api/audit?pageSize=1', 'superadmin'))?.entries), 'audit-projection-mismatch'); return { httpStatus: 200 }; });
    } finally {
      tokens.clear();
      for (const account of Object.values(fixture.accounts)) account.password = undefined;
      receipt.finishedAt = new Date().toISOString(); receipt.requests = requests;
      receipt.passed = receipt.checks.filter(({ status }) => status === 'pass').length;
      receipt.failed = receipt.checks.length - receipt.passed;
      receipt.complete = !receipt.incomplete;
      delete receipt.incomplete;
      await mkdir(directory, { recursive: true });
      const output = join(directory, 'receipt.json');
      await writeFile(output, JSON.stringify(receipt, null, 2), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      console.log(`Receipt: ${output}`);
      console.log(`Checks: ${receipt.passed} passed, ${receipt.failed} failed, ${requests} bounded requests.`);
      if (receipt.failed || !receipt.complete) process.exitCode = 1;
    }
  }

  async function selfCheck() {
    const assert = (await import('node:assert/strict')).default;
    guard(new URL('/api/session', APP), 'GET');
    guard(new URL('/rest/v1/rpc/erp_report_data', SUPABASE), 'POST');
    for (const [url, method] of [['http://localhost:3200/api/session', 'GET'], ['https://other.supabase.co/rest/v1/users', 'GET'],
      [`${APP}/api/register`, 'POST'], [`${SUPABASE}/auth/v1/recover`, 'POST'], [`${SUPABASE}/rest/v1/rpc/erp_update_user`, 'POST'], [`${SUPABASE}/rest/v1/product`, 'DELETE']]) {
      assert.throws(() => guard(new URL(url), method), SmokeFailure);
    }
    assert.equal(cents('-12.34'), -1234);
    assert.equal(money(cents(reference.revenue) - cents(reference.paid)), reference.balance);
    assert.throws(() => cents('1.001'), SmokeFailure);
    assert.deepEqual(safeDetails({ httpStatus: 403, records: 0, email: 'withheld', access_token: 'withheld', password: 'withheld', body: { salary: 1 } }), { httpStatus: 403, records: 0 });
    assert.throws(() => validateFixture({ qaOnly: true, projectRef: REF, anonKey: 'service-role-key', accounts: {} }), SmokeFailure);
    const syntheticFixture = { qaOnly: true, projectRef: REF, anonKey: 'sb_publishable_SYNTHETIC', accounts: Object.fromEntries(labels.map((label, i) =>
      [label, { id: `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`, email: `${label}@synthetic.invalid`, password: 'SYNTHETIC-ONLY' }])) };
    validateFixture(syntheticFixture);
    assert.throws(() => validateFixture({ ...syntheticFixture, projectRef: 'other-project' }), SmokeFailure);
    assert.throws(() => validateFixture({ ...syntheticFixture, accounts: { ...syntheticFixture.accounts, user: syntheticFixture.accounts.admin } }), SmokeFailure);
    const synthetic = Array.from({ length: 57 }, (_, i) => ({ id: `SYNTHETIC-${i}` }));
    const loaded = [];
    assert.deepEqual(await pages(async (page) => {
      loaded.push(page);
      return { status: 200, data: { total: 57, records: synthetic.slice((page - 1) * MAX_PAGE_SIZE, page * MAX_PAGE_SIZE) } };
    }, 'records', 'id', 57, MAX_PAGE_SIZE), synthetic);
    assert.deepEqual(loaded, [1, 2]);
    await assert.rejects(pages(async () => ({ status: 200, data: { total: 2, records: [{ id: 'duplicate' }, { id: 'duplicate' }] } }), 'records', 'id', 2), SmokeFailure);
    await assert.rejects(pages(async () => ({ status: 200, data: { total: 57, records: [] } }), 'records', 'id', 57, MAX_PAGE_SIZE), SmokeFailure);
    console.log('PASS offline target/method guards, signed cents, bounded pagination and receipt allowlist; no private files/network/accounts read.');
  }
  try { await (process.argv[2] === '--self-check' ? selfCheck() : main()); }
  catch (failure) {
    // Never print upstream errors, response bodies, arguments, stacks or secrets.
    console.error(`Hosted smoke stopped: ${failure instanceof SmokeFailure ? failure.code : 'infrastructure-failure'}.`);
    process.exitCode = 1;
  }
}
