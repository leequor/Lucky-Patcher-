# DBA Final Database Review

**Issue:** #170 — S4-DBA-06  
**Review date:** December 10, 2026  
**Branch:** `ivan-issue-170`

## 1. Review outcome

The remote database was inspected through read-only PostgreSQL catalog queries in the Supabase SQL Editor. A schema dump through the Supabase CLI could not be completed because Docker and Podman are not installed in the local environment.

No remote schema changes, migration pushes, migration repairs, resets, or destructive operations were performed.

## 2. Migration history

The linked migration list reported 21 local migration files, but only these four timestamps appeared in remote migration history:

- `20261105160000`
- `20261122160000`
- `20261126100000`
- `20261126160000`

This indicates migration-history drift. It does not prove that every unregistered migration is absent from the remote schema; several corresponding objects already exist.

## 3. Remote schema findings

The remote schema contains the expected legacy business tables, including `customer`, `product`, `employee`, `department`, `job`, `jobhistory`, `sales`, `salesdetail`, and `payment`.

It also contains newer objects such as `users`, `user_rights`, `employee_job_history`, `employee_current_job`, active-record views, and the price-history index.

### Critical differences

- The remote database contains `sales`, `salesdetail`, and `payment`; it does not contain the newer `sale`, `sale_detail`, and `sale_payment` tables.
- The remote `audit_log` uses the legacy columns `audit_id`, `table_name`, `record_key`, `old_values`, `new_values`, `action_by`, and `action_at`.
- The newer sales migrations expect audit columns `entity_type`, `entity_id`, `actor_id`, `details`, and `created_at`.
- Consequently, the new sales audit triggers are not compatible with the currently observed remote `audit_log` structure.
- The remote `employee_current_job` view exposes `jobtitle`, sourced from `job.jobdesc`.

## 4. Rebuild and migration strategy

A clean rebuild has not been performed. The CLI schema dump was blocked by the missing Docker/Podman runtime.

Recommended safe verification procedure:

1. Install and start Docker Desktop or Podman.
2. Use a disposable local Supabase environment or a separate staging project.
3. Rebuild that disposable environment from the repository migrations in timestamp order.
4. Run the SQL verification files under `supabase/tests/`.
5. Run application tests and build checks.
6. Compare the rebuilt schema with the documented expected schema before considering any production reconciliation.

Do not run `supabase db reset` against the shared or production project. Do not use `supabase db push --include-all` or migration repair to resolve the history discrepancy without a reviewed reconciliation plan.

## 5. Backup status

A production data backup was not independently verified during this review. The schema inspection query is not a backup.

Before any future production migration or reconciliation, confirm a recent backup or point-in-time recovery availability in Supabase Dashboard. Record the backup timestamp and recovery details here after verification. Do not commit database credentials or backup data to this repository.

## 6. Verification evidence

- Supabase SQL Editor catalog query executed and returned relations, columns, foreign keys, indexes, and RLS policies.
- Remote migration history inspected with `supabase migration list --linked`.
- CLI schema dump attempted but blocked because Docker/Podman was unavailable.
- No production database mutation was performed.

## 7. Final status

The remote schema review is complete, and the observed differences are documented. A clean migration rebuild and production backup confirmation remain outstanding. Production migration reconciliation is intentionally deferred to avoid damaging the shared database.
