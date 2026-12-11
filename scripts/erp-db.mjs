import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const defaultRoot = new URL("../supabase/migrations/", import.meta.url);

// Platform boundary only. Business prerequisites belong in versioned migrations.
const bootstrap = `
  create role anon nologin nosuperuser nobypassrls;
  create role authenticated nologin nosuperuser nobypassrls;
  create role service_role nologin nosuperuser bypassrls;
  create schema auth;
  create schema extensions;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    instance_id uuid, aud text, role text, email text,
    encrypted_password text, email_confirmed_at timestamptz,
    raw_app_meta_data jsonb not null default '{}',
    raw_user_meta_data jsonb not null default '{}',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );
  alter table auth.users enable row level security;
  revoke all on auth.users from public, anon, authenticated;
  grant all on auth.users to service_role;
  grant usage on schema public, auth, extensions to anon, authenticated, service_role;
  revoke create on schema public from public;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  create function auth.uid() returns uuid language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),
      nullif(current_setting('request.jwt.claims',true),'')::jsonb ->> 'sub')::uuid;
  $$;
  create function auth.role() returns text language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claim.role',true),''),
      nullif(current_setting('request.jwt.claims',true),'')::jsonb ->> 'role');
  $$;
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb;
  $$;
  revoke all on function auth.uid(), auth.role(), auth.jwt() from public;
  grant execute on function auth.uid(), auth.role(), auth.jwt() to anon, authenticated, service_role;
`;

async function loadPGlite() {
  try {
    return {
      ...await import("@electric-sql/pglite"),
      ...await import("@electric-sql/pglite/contrib/pg_trgm"),
    };
  } catch (error) {
    if (error.code !== "ERR_MODULE_NOT_FOUND") throw error;
    if (!process.env.PGLITE_MODULE) {
      throw new Error("PGlite is not installed in this checkout. Set PGLITE_MODULE to an existing @electric-sql/pglite package directory; this harness installs nothing.");
    }
    const directory = resolve(process.env.PGLITE_MODULE);
    return {
      ...await import(pathToFileURL(resolve(directory, "dist/index.js"))),
      ...await import(pathToFileURL(resolve(directory, "dist/contrib/pg_trgm.js"))),
    };
  }
}

/**
 * Disposable single-connection PostgreSQL; never connects to a hosted database.
 * migrationRoot is a directory path/URL, defaulting to this project's migrations.
 * through is an exact inclusive filename; omitted means all versioned SQL files.
 * Callbacks must use tx, not raw db/nested helpers (which would deadlock).
 * SET LOCAL ROLE/JWT emulates request privileges, not HTTP, logins or a sandbox.
 * One connection cannot prove concurrency, locking races or Supabase runtime parity.
 */
export async function createDatabase({ through, migrationRoot = process.env.ERP_MIGRATIONS_DIR || defaultRoot } = {}) {
  const directory = migrationRoot instanceof URL ? migrationRoot : pathToFileURL(`${resolve(migrationRoot)}/`);
  const files = (await readdir(directory)).filter((name) => /^\d{14}_.+\.sql$/.test(name)).sort();
  if (!files.length) throw new Error("No versioned SQL migrations found.");
  if (through !== undefined && !files.includes(through)) throw new Error(`Unknown migration filename: ${through}`);
  const { PGlite, pg_trgm } = await loadPGlite();
  const db = await PGlite.create({ extensions: { pg_trgm } });
  const migrations = [];
  try {
    await db.exec(bootstrap);
    for (const name of files) {
      try {
        await db.exec(await readFile(new URL(name, directory), "utf8"));
      } catch (error) {
        const failure = new Error(`Migration ${name} failed [${error.code || "SQL"}]: ${error.message.slice(0, 300)}`);
        failure.code = error.code;
        failure.migration = name;
        throw failure;
      }
      migrations.push(name);
      if (name === through) break;
    }
  } catch (error) {
    await db.close();
    throw error;
  }
  const asRole = (role, id, callback, claims = {}) => db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`); // role is always an internal literal.
    await tx.query(`select set_config('request.jwt.claim.sub',$1,true),
      set_config('request.jwt.claim.role',$2,true), set_config('request.jwt.claims',$3,true)`,
    [id ?? "", role, JSON.stringify({ ...claims, sub: id ?? null, role })]);
    return callback(tx);
  });
  return {
    db, migrations,
    asUser: (id, callback, claims) => asRole(id == null ? "anon" : "authenticated", id, callback, claims),
    asService: (callback, actorId = null) => asRole("service_role", actorId, callback),
    close: () => db.close(),
  };
}
