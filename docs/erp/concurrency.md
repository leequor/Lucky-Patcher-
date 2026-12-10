# Local concurrency proof

Verified on 2026-12-11: **platform ownership regression and 8/8 schedules passed**
on PostgreSQL 17.12 after all 40 current migration files, using backend PIDs
22160 and 20504. Migrations ran as actual `postgres` with `NOSUPERUSER`,
`NOBYPASSRLS` and no membership in the platform Auth owner role. The seven lock schedules
each observed exactly two clients and the real blocker before release; the
numbering case observed two distinct uncommitted transaction IDs.
Cluster shutdown/data removal passed, with an independent OS check finding no
owned PostgreSQL processes or fixture port listeners. Default `node --test`
produced one explicit skip with a deliberately invalid binary path.

- [Current ownership/concurrency evidence and 40-file migration SHA256 manifest](http://127.0.0.1:43179/open/f9464091-4fa8-4a2d-8caa-98c8b38118e4/result.json)
- [Captured ownership/concurrency execution output](http://127.0.0.1:43179/open/bfb2cb4f-3c3b-4794-95fd-8b292817b642/hope-erp-concurrency-ownership-final.log)

The fixture legacy function OID 16421 and trigger OID 16422, definition hashes,
owners/ACLs and enabled state remained identical. The existing synthetic Auth
row fingerprint, including its nonempty password fixture, also remained identical.
Both new and existing identities received pending User ERP profiles; the legacy
signup path continued to provision its own profile. The earlier 39-file receipt
is historical; this newer run includes the namespaced signup correction and the
renamed payment-balance compatibility migration.

Run the explicit infrastructure harness with PostgreSQL 17 binaries and the
matching `lib/` and `share/` trees, including `pg_trgm`:

```powershell
node scripts/test-erp-concurrency.mjs --pg-bin 'C:\Users\nekoc\AppData\Local\Temp\opencode\hope-erp-postgres-17.12\pgsql\bin'
```

The harness creates a fresh cluster under `%LOCALAPPDATA%\Temp\opencode\hope-erp-concurrency\run-*`,
binds only `127.0.0.1` on a temporary port, loads the platform bootstrap from
`scripts/erp-db.mjs`, and applies the unchanged migration files in chronological
order. It accepts no database URL, credentials, existing cluster, or hosted target.
It installs nothing and changes no Windows services or global configuration.

![Two-session transaction barrier](concurrency.svg)

The cluster initializes with a separate bootstrap administrator because
PostgreSQL requires its bootstrap role to stay superuser. It then creates the
`postgres` login and later demotes it; migration connections reconnect as that
actual login, without assuming a role from a superuser session.

Before migrations, a fixture-only platform role owns `auth.users`, the `auth`
schema, a legacy `public.handle_new_user()` function, its original
`on_auth_user_created` trigger, and the legacy profile sink. The migrator receives
ordinary Auth CRUD, `REFERENCES`, `TRIGGER` and schema usage permissions, plus a
fixture-only RLS policy for synthetic Auth writes. It receives no membership in
the Auth owner role. `postgres` is changed to `NOSUPERUSER NOBYPASSRLS`, and the
migration process reconnects before executing any migration.

The regression verifies `session_user=current_user='postgres'`, actual
`rolsuper=false`, `is_superuser=off`, `rolbypassrls=false`, and no platform-owner
membership. It requires a real attempted legacy trigger rename to fail with
`42501`. After the chain, the legacy function/trigger OIDs, definition hashes,
function grants, owners and trigger state must match exactly; a separate ERP
signup trigger must exist. A new synthetic Auth insert must create both its
legacy profile and an ERP pending User with setup required, no approval and all
five modules disabled, despite privileged signup metadata. An existing synthetic
identity must also backfill as pending User.
The full existing synthetic Auth row is fingerprinted before and after the
chain, including its opaque `encrypted_password` fixture. Its raw password value
is never returned in the report, and the fingerprints must remain equal.

Exactly two persistent `psql` connections run the races as `authenticated` with
synthetic actor claims. The owner connection temporarily resets its role to
observe the other backend's live lock wait, retaining its open transaction.
Before releasing the first transaction, every case requires different backend
PIDs, exactly two client connections, `wait_event_type='Lock'`, and the holder PID
in `pg_blocking_pids(contender)`. A three-second observation deadline and five/eight-second
lock/statement timeouts fail a missing barrier or hang. No sleep determines order.

| Gate | Overlapping attempts | Required committed result |
| --- | --- | --- |
| Payments | Two distinct 60.00 requests against 100.00 | One payment; second `23514`; paid 60.00, balance 40.00 |
| Payment replay | Same 100.00 request twice | One payment and receipt; second returns `replayed=true` at zero balance |
| Last permanent Superadmin | Block owner A; demote owner B | First commits, second `23514`; owner B and its version stay unchanged |
| Parent/child lifecycle | Delete empty sale; add its detail | Second `P0002`; deleted sale retains no child rows |
| Parent/child lifecycle | Restore detail; delete its sale | Second `23514`; both parent and restored child stay active |
| Employee history | Two salaries on one employee/effective date | Second `23505`; one active row retains first salary |
| Product price history | Two prices on one product/effective date | Second `23505`; one active row retains first price |
| Sale numbering | Parallel creates with independent customer/employee masters | Distinct auto-numbers allocated before either commits; both persist once |

The numbering case uses two different master rows so a shared customer lock
cannot serialize allocation. It observes two distinct open transaction IDs and
confirms A cannot yet see B's uncommitted sale before both commits.

The common account-management actor has a future separation date: it is still
authorized but does not count as the permanent owner. This isolates the final-owner
guard from self-demotion and competing-actor invalidation. Identity guard disabling
is limited to the initial synthetic fixture bootstrap, matching existing domain
tests; all guards remain enabled during races.

`result.json` records migration SHA256 values, backend PIDs, lock observations,
SQLSTATEs, final invariant descriptions and cleanup. The harness stops its own
cluster and removes its data directory in `finally`; only the synthetic setup SQL,
server log and result remain. A cleanup failure makes the process fail and leaves
the exact cluster path in that result. `NODE_TEST_CONTEXT` registers one explicit
skip before executable discovery or infrastructure work, so ordinary `npm test`
cannot start PostgreSQL.

This is local PostgreSQL transaction proof. It does not verify GoTrue, HTTP,
PostgREST, email, hosted connection pooling, deployment, or production data.
