import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseAuditParams } from "../app/lib/audit-query.mjs";

// Source contracts only. The primary runs the operator script in disposable PostgreSQL.
const script = readFileSync(new URL("../scripts/bootstrap-erp-owner.sql", import.meta.url), "utf8");
const sql = script.replace(/^\s*--.*$/gm, "");
const guard = readFileSync(new URL("../supabase/migrations/20261210170500_user_management_transactions.sql", import.meta.url), "utf8");
const setup = readFileSync(new URL("../supabase/migrations/20261210171000_one_time_account_setup.sql", import.meta.url), "utf8");

test("bootstrap is a direct unimpersonated database/table-owner script with no persistent RPC", () => {
  assert.match(sql, /current_user <> session_user/);
  assert.match(sql, /session_user IN \('anon','authenticated','service_role','authenticator'\)/);
  assert.match(sql, /pg_database d JOIN pg_roles r ON r\.oid = d\.datdba/);
  assert.match(sql, /c\.oid = 'public\.users'::regclass AND r\.rolname = current_user/);
  assert.doesNotMatch(sql, /CREATE\s+(?:OR REPLACE\s+)?(?:FUNCTION|PROCEDURE)|\bGRANT\b|\bSECURITY DEFINER\b/i);
});

test("owner identity is mandatory and psql inputs use SQL literal quoting", () => {
  assert.match(sql, /set_config\('erp\.bootstrap_owner_id', :'owner_auth_id'::uuid::text, true\)/);
  assert.match(sql, /set_config\('erp\.bootstrap_owner_email', lower\(btrim\(:'owner_email'\)\), true\)/);
  assert.doesNotMatch(sql, /\\set\s+owner_(?:auth_id|email)\b/);
  assert.doesNotMatch(sql, /(?<!'):(?:owner_auth_id|owner_email)\b/);
  assert.match(sql, /lower\(v_auth\.email\) IS DISTINCT FROM v_email OR v_auth\.email_confirmed_at IS NULL/);
  assert.match(sql, /lower\(v_target\.email\) IS DISTINCT FROM v_email/);
  assert.ok(sql.indexOf("email_confirmed_at IS NULL") < sql.indexOf("UPDATE public.users SET"));
});

test("the shared access advisory lock serializes the enabled-superadmin check before writing", () => {
  assert.match(guard, /pg_advisory_xact_lock\(721904731\)/);
  assert.match(sql, /pg_advisory_xact_lock\(721904731\)/);
  assert.match(sql, /LOCK TABLE public\.users IN SHARE ROW EXCLUSIVE MODE/);
  assert.ok(sql.indexOf("FROM auth.users WHERE id = v_id FOR SHARE") < sql.indexOf("pg_advisory_xact_lock"),
    "Match the Auth email-event lock order to avoid a bootstrap/Auth lock inversion");
  const count = sql.indexOf("IF EXISTS (SELECT 1 FROM public.users WHERE role = 'superadmin'");
  assert.ok(sql.indexOf("pg_advisory_xact_lock") < count);
  assert.ok(count < sql.indexOf("UPDATE public.users SET"));
  assert.match(sql.slice(count), /account_status = 'active'\s+AND NOT password_setup_required AND NOT is_deleted\s+AND \(separation_date IS NULL OR separation_date > CURRENT_DATE\)/);
  assert.match(sql, /An enabled superadmin already exists\. Use the normal Users flow\./);
});

test("default dry-run uses a read-only transaction and returns before trigger changes/writes", () => {
  assert.match(sql, /\\set dry_run true/);
  assert.match(sql, /SELECT :'dry_run'::boolean AS bootstrap_dry_run/);
  assert.match(sql, /\\if :bootstrap_dry_run\s+BEGIN READ ONLY;\s+\\else\s+BEGIN;/);
  const preview = sql.match(/IF v_dry_run THEN[\s\S]*?RETURN;\s+END IF;/)?.[0];
  assert.ok(preview);
  assert.ok(sql.indexOf(preview) < sql.indexOf("DISABLE TRIGGER"));
  assert.match(sql, /\\if :bootstrap_dry_run\s+ROLLBACK;\s+\\else\s+COMMIT;/);
});

test("approval cannot claim password completion without explicit opt-in and an existing password", () => {
  assert.match(sql, /\\set complete_existing_password false/);
  assert.match(sql, /coalesce\(encrypted_password, ''\) <> '' AS has_password/);
  assert.equal((sql.match(/encrypted_password/g) || []).length, 1);
  assert.match(sql, /IF v_complete AND NOT v_auth\.has_password THEN\s+RAISE EXCEPTION/);
  assert.match(sql, /account_status = CASE WHEN v_complete THEN 'active' ELSE 'pending' END/);
  assert.match(sql, /password_setup_required = NOT v_complete/);
  assert.match(sql, /password_setup_completed_at = CASE WHEN v_complete THEN now\(\) ELSE password_setup_completed_at END/);
  assert.match(setup, /IF NOT public\.erp_has_right\('audit.view'\) THEN RAISE EXCEPTION 'Active superadmin required\.'/);
  assert.doesNotMatch(sql, /(?:INSERT INTO|UPDATE|DELETE FROM)\s+auth\.|user_password_setup|erp_issue_password_setup|crypt\(|gen_random|password\s*[:=]\s*['"]/i);
});

test("only the chosen profile changes; ineligible profiles and unexpected guard state fail closed", () => {
  assert.match(sql, /v_target\.is_deleted OR v_target\.separation_date IS NOT NULL/);
  assert.match(sql, /v_target\.account_status NOT IN \('pending','active'\)/);
  const update = sql.match(/UPDATE public\.users SET[\s\S]*?;/)?.[0];
  assert.ok(update);
  assert.match(update, /WHERE id = v_id;/);
  assert.match(update, /access_version = access_version \+ 1/);
  assert.doesNotMatch(update, /\bid\s*=.*?[,\n]|\bemail\s*=|\bempno\s*=|\bis_deleted\s*=|\bseparation_date\s*=|\bcreated_at\s*=/);
  assert.match(sql, /GET DIAGNOSTICS v_count = ROW_COUNT;\s+IF v_count <> 1 THEN RAISE EXCEPTION/);
  assert.match(sql, /tgname IN \('erp_guard_identity_update','erp_audit_identity_update'\) AND tgenabled = 'O'\) <> 2/);
});

test("only the exact identity guard is bypassed and restored in the transaction", () => {
  assert.deepEqual([...sql.matchAll(/DISABLE TRIGGER (\w+)/g)].map((match) => match[1]), ["erp_guard_identity_update"]);
  assert.equal((sql.match(/ENABLE TRIGGER erp_guard_identity_update;/g) || []).length, 1);
  assert.doesNotMatch(sql, /DISABLE (?:ROW LEVEL SECURITY|TRIGGER (?:ALL|USER))|session_replication_role|EXCEPTION WHEN/i);
  assert.ok(sql.indexOf("DISABLE TRIGGER") < sql.indexOf("UPDATE public.users SET"));
  assert.ok(sql.indexOf("UPDATE public.users SET") < sql.indexOf("ENABLE TRIGGER"));
  assert.ok(sql.indexOf("ENABLE TRIGGER") < sql.indexOf("INSERT INTO public.audit_log"));
  assert.match(sql, /\\set ON_ERROR_STOP on/);
});

test("audit keeps a chosen Auth actor and explicit SQL operator/operation without credential data", () => {
  assert.match(sql, /set_config\('request\.jwt\.claim\.sub', v_id::text, true\)/);
  assert.match(sql, /VALUES \('user',v_id::text,'update',v_id,jsonb_build_object\(/);
  assert.match(sql, /'operation','bootstrap_first_superadmin','operator_role',session_user/);
  assert.match(sql, /'password_basis',CASE WHEN v_complete THEN 'owner_attested_existing_auth_password'/);
  const audit = sql.slice(sql.indexOf("INSERT INTO public.audit_log"));
  assert.doesNotMatch(audit, /encrypted_password|token_hash|to_jsonb\(v_auth\)|v_auth\.has_password/);
  assert.equal(parseAuditParams(new URLSearchParams({ action: "update" })).filters?.action, "update");
});
