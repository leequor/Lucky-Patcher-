# Bootstrap the first ERP owner

Current release state (2026-12-11): **Neko Chan / `nekochards@gmail.com` is an active Superadmin**, with setup completed and setup-required false. After the owner reported completing password recovery and supplied a signed-in screenshot, the guarded script activated the selected profile at `2026-12-10T18:02:53.124Z`; independent reads verified its database permissions, one activation audit and enabled guard/audit triggers. The complete Auth row, including the new personal credential, was unchanged during activation. Refresh the current browser or click **Check account status**. No personal password or session was captured. See [current release evidence](release-evidence.md) and its [verification diagram](release-evidence.svg).

An active owner now exists. **Do not rerun the bootstrap to verify or manage this account**; use read-only checks and the normal Users workflow. The procedure below remains the reproducible first-owner runbook for another eligible, migrated environment.

The database owner runs [bootstrap-erp-owner.sql](../../scripts/bootstrap-erp-owner.sql) through `psql` against an already migrated ERP database. It promotes exactly one **existing, email-confirmed Auth account with a matching ERP profile**. The operator supplies both its Auth UUID and email. There is no bootstrap HTTP endpoint, persistent function, account creation, password assignment or email delivery.

```text
Owner selects existing confirmed account
                  |
      read-only owner/identity preflight
                  |
       no enabled superadmin exists
           /                  \
   approval only       existing personal password attested
   pending + setup     active first superadmin
   still required               |
                       normal Users approval/setup flow
```

## Inputs and prerequisites

Use `psql` with `-X` and a private libpq service entry named `erp_owner` for the direct **database owner that also owns `public.users`**. Connection credentials stay in the operator's existing protected configuration. A service-role API key, browser JWT, or `SET ROLE` session cannot run this path. The operator also needs permission to read/lock the chosen Auth row and insert audit records.

Apply the identity/access migrations through `20261210171000_one_time_account_setup.sql` and the remaining application migrations first. Both `erp_guard_identity_update` and `erp_audit_identity_update` must exist and have their normal enabled state. Unexpected trigger state aborts the script.

The owner must choose the intended existing account and confirm control of it. Both stored Auth email and ERP profile email must match the supplied email, ignoring case. Auth email confirmation must already be present; the script never confirms an email itself. Blocked, disapproved, deleted or separated profiles, including profiles with a scheduled separation date, are rejected.

| `psql` variable | Meaning | Default |
| --- | --- | --- |
| `owner_auth_id` | Exact existing Auth UUID chosen by the owner | Required |
| `owner_email` | That account's already confirmed email | Required |
| `dry_run` | Run the preflight in `BEGIN READ ONLY`, then roll back | `true` |
| `complete_existing_password` | Operator attests that the owner already has and knows their own existing Auth password | `false` |

Missing identity inputs or invalid UUID/boolean values stop execution. Inputs use `psql` SQL-literal quoting; do not edit SQL to interpolate them manually.

## `--dry-run` / read-only verification

For this SQL operator script, the supported dry-run option is **`--set=dry_run=true`**, rather than an invented `psql --dry-run` flag. It is also the default. This mode takes the same transaction-level advisory lock and validates eligibility, but uses a read-only transaction, changes no trigger, writes no profile/audit row and rolls back. Its displayed profile remains the actual current state; the notice reports the proposed status. Actual application reruns every check under write locks.

From the repository root in PowerShell:

```powershell
$ownerId = Read-Host 'Existing confirmed owner Auth UUID'
$ownerEmail = Read-Host 'Existing confirmed owner email'
psql 'service=erp_owner' -X --set=ON_ERROR_STOP=1 --set="owner_auth_id=$ownerId" --set="owner_email=$ownerEmail" --set=dry_run=true --set=complete_existing_password=true --file=scripts/bootstrap-erp-owner.sql
```

Set `complete_existing_password=true` only after the owner has established that they know their personal Auth password. SQL checks **only the nonempty-password boolean**, never retrieves or prints the encrypted value. That boolean alone cannot prove the owner knows it: normal ERP registration creates an unknown random server credential. Do not attest completion for that unknown credential, an OAuth-only account, or a password supplied by another person. Do not put a password, token or connection secret in these arguments or this repository.

## Apply the selected bootstrap mode

After the preflight succeeds and the owner has attested an existing personal password, apply with the same selected identity:

```powershell
psql 'service=erp_owner' -X --set=ON_ERROR_STOP=1 --set="owner_auth_id=$ownerId" --set="owner_email=$ownerEmail" --set=dry_run=false --set=complete_existing_password=true --file=scripts/bootstrap-erp-owner.sql
```

This sets `role=superadmin`, approval fields, `account_status=active`, `password_setup_required=false` and a completion timestamp, without setting or changing any Auth credential. It increments `access_version` once. IDs, creation time, name, email, employee linkage and lifecycle fields remain intact.

**Approval only:** use `complete_existing_password=false` for both preflight and apply. The profile becomes an approved, pending superadmin with `password_setup_required=true`; the script does not create a completion timestamp. It is deliberately unable to administer ERP yet. A prior completion timestamp, if present, is historical and does not bypass the pending/required gates.

The SQL `erp_issue_password_setup` RPC itself requires `erp_has_right('audit.view')`, meaning an active, setup-completed superadmin. It cannot solve the first-owner setup loop. If the chosen owner lacks a known personal password, the owner must complete their real Auth password enrollment/recovery themselves, then rerun this guarded bootstrap for the same account with the explicit existing-password option. This script sends no email, creates no setup token and never fabricates `user_password_setup` records or password-change evidence. Once enabled, the first owner uses **Users** for later approvals, setup links and role changes.

An enabled superadmin means the current access gate's `role=superadmin`, `account_status=active`, `password_setup_required=false`, not deleted, and no effective separation. If any such account exists, even the same selected account, both preflight and apply refuse. Routine promotion and account recovery belong to the normal Users flow, rather than another bootstrap.

## Transaction and audit behavior

The script shares advisory lock **721904731** with the existing user-management/setup routines. Apply first holds a share lock on the selected Auth row, then takes the advisory lock, then locks `public.users` against concurrent writes before counting/checking accounts. This matches the Auth email-event lock order. The count check and single-row promotion are in one transaction.

Only `public.users`'s exact `erp_guard_identity_update` trigger is temporarily disabled, after validating both expected identity triggers. It is restored before the explicit bootstrap audit insert and commit. Normal identity auditing stays enabled. Errors stop `psql`; transaction rollback restores data and trigger state together. RLS, internal constraints and other triggers are never disabled. No bootstrap routine or grant remains installed.

The normal identity audit records before/after values with the chosen owner as actor. A second canonical `action=update` entry records `details.operation=bootstrap_first_superadmin`, the chosen Auth actor UUID, `operator_role=session_user`, password-completion basis, and safe before/after account fields. The transaction-local actor setting is audit attribution, not a usable JWT. Neither record contains a password, encrypted password or token.

After a committed application, inspect the result with read-only SQL; do not rerun bootstrap to verify an already enabled owner. In `psql`, set `owner_auth_id` to the same UUID and run:

```sql
BEGIN READ ONLY;
SELECT id, email, role, account_status, approved_at, approved_by,
       password_setup_required, password_setup_completed_at, access_version
FROM public.users WHERE id = :'owner_auth_id'::uuid;
SELECT tgname, tgenabled FROM pg_catalog.pg_trigger
WHERE tgrelid = 'public.users'::regclass
  AND tgname IN ('erp_guard_identity_update','erp_audit_identity_update');
SELECT actor_id, action, details->>'operation' AS operation,
       details->>'operator_role' AS operator_role, created_at
FROM public.audit_log WHERE entity_type = 'user' AND entity_id = :'owner_auth_id'
  AND details->>'operation' = 'bootstrap_first_superadmin'
ORDER BY created_at DESC;
ROLLBACK;
```

For the existing-password mode, expect one active chosen superadmin, setup-required false, an approval/completion timestamp, both triggers in mode `O`, and one explicit bootstrap operation entry with the selected UUID as actor. Approval-only leaves pending/required true and still cannot call privileged routines. The owner then signs in normally with their existing Auth password; Auth/provider restrictions still apply.

## Verification boundary

Run the local source contracts without a database:

```sh
node --max-old-space-size=128 --test --test-concurrency=1 tests/owner-bootstrap.test.mjs
```

These checks do not execute SQL. Primary must validate the script with `psql` on disposable migrated PostgreSQL: successful preview with no changed data/audits/triggers; rejected API/impersonated/nonowner sessions; missing/mismatched/unconfirmed identities; ineligible profiles; completion rejected with an empty/null Auth password; approval-only retaining the setup gate; successful explicit existing-password activation changing only the selected profile; both audit records and restored triggers; second-owner/repeated activation rejected; concurrent bootstrap attempts serialized; and an induced write/audit failure rolling back both promotion and trigger state. Test fixtures must remain outside this operator script.

The original specialist artifact work performed no account selection, email delivery or hosted mutation. The coordinator's later selected-owner activation is recorded at the top; this distinction preserves the original runbook's verification scope.
