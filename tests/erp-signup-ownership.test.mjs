import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadMigrations, splitSql } from '../scripts/erp-cutover.mjs';

const migrations = await loadMigrations();
const signupFiles = ['20261105160000_create_users_and_roles.sql', '20261202160000_add_employee_profile_fields.sql', '20261210170000_identity_access.sql'];

// Real nonowner execution and the 42501 negative control live in the existing
// disposable PostgreSQL 17.12 concurrency harness; this guard starts no database.
test('ERP signup migrations use their own function/trigger and never mutate legacy signup identities', () => {
  assert.equal(migrations.length, 40);
  for (const migration of migrations) {
    assert.doesNotMatch(migration.source, /\bpublic\.handle_new_user\b|\bhope_preserved_auth_signup\b|(?<!erp_)\bon_auth_user_created\b/i, `${migration.file} references a legacy signup object`);
  }
  for (const file of signupFiles) {
    const migration = migrations.find((entry) => entry.file === file);
    assert.match(migration.source, /CREATE OR REPLACE FUNCTION public\.erp_handle_new_user\(\)/, `${file} must target the ERP function`);
  }
  const initial = migrations.find((entry) => entry.file === signupFiles[0]).source;
  assert.match(initial, /CREATE TRIGGER erp_on_auth_user_created\s+AFTER INSERT ON auth\.users[\s\S]*EXECUTE FUNCTION public\.erp_handle_new_user\(\)/);
  assert.doesNotMatch(initial, /DROP TRIGGER|ALTER TRIGGER/i, 'initial trigger creation needs TRIGGER privilege only');
  const guard = migrations.find((entry) => entry.file === '20261028000000_preserve_patchwork_signup.sql').source;
  assert.doesNotMatch(guard, /\b(?:ALTER|CREATE|DROP|INSERT|UPDATE|DELETE|GRANT|REVOKE)\b/i, 'early migration only checks reserved ERP names');
  const backfill = migrations.find((entry) => entry.file === '20261211090000_restore_patchwork_signup.sql');
  assert.equal(backfill.statements.length, 2);
  assert.deepEqual(splitSql(backfill.source).map((statement) => statement.tokens.slice(0, 5).map((token) => token.value).join(' ')),
    ['INSERT INTO PUBLIC . USERS', 'INSERT INTO PUBLIC . USER_MODULES']);
});
