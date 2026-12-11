"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ACCOUNT_STATUSES } from "../lib/user-validation.mjs";
import { ACTION_RIGHTS, ALL_RIGHT_CODES, MODULE_KEYS, PERMISSION_GROUPS, canManageTarget } from "../lib/rights-registry.mjs";
import { getSupabaseClient } from "./supabase-client";

const control = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:opacity-50";
const button = `${control} font-semibold disabled:cursor-not-allowed`;
const primary = `${button} button-primary`;
const emptyModules = () => Object.fromEntries(MODULE_KEYS.map((key) => [key, false]));

function useUserDialog(opener) {
  const dialog = useRef(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => {
      if (element.open) element.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [opener]);
  return dialog;
}

function UserEditor({ detail, actor, opener, request, onClose, onSaved }) {
  const user = detail?.user;
  const dialog = useUserDialog(opener);
  const [name, setName] = useState(user?.name || "");
  const [email, setEmail] = useState(user?.email || "");
  const [empno, setEmpno] = useState(user?.empno || "");
  const [emailReview, setEmailReview] = useState(false);
  const [role, setRole] = useState(user?.role || "user");
  const [status, setStatus] = useState(user?.account_status || "pending");
  const [rights, setRights] = useState((detail?.rights || []).filter((code) => ALL_RIGHT_CODES.includes(code)));
  const [modules, setModules] = useState(detail?.modules || emptyModules());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState(null);
  const [registrationUncertain, setRegistrationUncertain] = useState(false);
  const self = user?.id === actor.id;

  function toggleGroup(group, enabled, all = false) {
    const groupCodes = [group.view, ...Object.keys(group.items)];
    setModules((previous) => ({ ...previous, [group.key]: enabled }));
    setRights((previous) => [...new Set([
      ...previous.filter((code) => enabled && !all || !groupCodes.includes(code)),
      ...(enabled ? all ? groupCodes : [group.view] : []),
    ])]);
  }

  async function save(event) {
    event.preventDefault();
    if (!review) {
      const form = new FormData(event.currentTarget);
      setReview({ name, role,
        ...(user ? { account_status: status, empno: empno || null, expectedVersion: user.access_version } : { email: String(form.get("email")) }),
        ...(role === "user" ? { rights, modules } : {}),
      });
      return;
    }
    setBusy(true); setError("");
    try {
      const result = await request(user ? `/api/users/${encodeURIComponent(user.id)}` : "/api/users", {
        method: user ? "PATCH" : "POST", body: JSON.stringify(review),
      });
      onSaved(result.message || "Account and access settings saved.");
    } catch (failure) {
      if (!user && failure.registeredUserId) {
        onSaved("Account registered pending approval. Its settings were not saved; search for it and finish approval.");
        return;
      }
      setError(failure.message);
      if (!user && (failure.status === 502 || !failure.status)) setRegistrationUncertain(true);
      if (failure.status === 409) setReview(null);
    } finally { setBusy(false); }
  }

  async function saveEmail() {
    if (!emailReview) { setEmailReview(true); return; }
    setBusy(true); setError("");
    try {
      const result = await request(`/api/users/${encodeURIComponent(user.id)}`, { method: "PATCH", body: JSON.stringify({ email, expectedVersion: user.access_version }) });
      onSaved(result.message || "Account email updated.");
    } catch (failure) { setError(failure.message); } finally { setBusy(false); }
  }

  const assignedCount = rights.filter((code) => Object.hasOwn(ACTION_RIGHTS, code) && modules[code.split(".")[0]]).length;
  return (
    <dialog ref={dialog} aria-labelledby="user-editor-title" className="m-auto max-h-[90dvh] w-[min(52rem,95vw)] overflow-y-auto rounded-xl border border-slate-300 bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-950/50"
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
      <h2 id="user-editor-title" className="text-xl font-bold">{user ? "Edit account & access" : "Add user"}</h2>
      <p className="mt-1 break-words text-sm text-slate-600">{user?.email || "Create an account, then set its approval and module access."}</p>
      <form onSubmit={save} className="mt-5 space-y-5">
        <fieldset disabled={busy || !!review} className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1 text-sm font-medium">Full name
            <input className={control} value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} autoComplete="name" />
          </label>
          <label className="grid gap-1 text-sm font-medium">Email
            <input className={control} name="email" type="email" value={email} onChange={(event) => { setEmail(event.target.value); setEmailReview(false); }} required maxLength={254} autoComplete="off" />
          </label>
          <label className="grid gap-1 text-sm font-medium">Role
            <select className={control} value={role} onChange={(event) => setRole(event.target.value)} disabled={actor.role !== "superadmin" || self}>
              <option value="user">User</option>
              {(actor.role === "superadmin" || role === "admin") && <option value="admin">Admin</option>}
              {(actor.role === "superadmin" || role === "superadmin") && <option value="superadmin">Superadmin</option>}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-medium">Account status
            <select className={control} value={status} onChange={(event) => setStatus(event.target.value)} disabled={!user || self || !["active", "blocked"].includes(user.account_status) || user?.is_deleted || !!user?.separation_date && user.separation_date <= new Date().toISOString().slice(0, 10)}>
              {(user && ["active", "blocked"].includes(user.account_status) ? ["active", "blocked"] : [status]).map((value) => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}
            </select>
          </label>
          {user && <label className="grid gap-1 text-sm font-medium">Linked employee number (optional)
            <input className={control} value={empno} onChange={(event) => setEmpno(event.target.value)} maxLength={50} pattern="[A-Za-z0-9._-]+" placeholder="Existing employee number" />
            <span className="text-xs text-slate-500">Must match an existing employee record. Leave blank to unlink.</span>
          </label>}
        </fieldset>
        {!user && <p className="text-sm text-slate-600">New accounts start pending. A superadmin approves registration and emails a one-time password setup link.</p>}
        {user && email !== user.email && <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm">
          <p>Email changes save separately and invalidate outstanding initial-setup links. {emailReview && <>Confirm the new address: <strong>{email}</strong>.</>}</p>
          <button type="button" className={`${button} mt-3`} disabled={busy || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)} onClick={saveEmail}>{emailReview ? "Confirm email change" : "Review email change"}</button>
        </div>}
        {self && <p className="text-sm text-slate-600">Your own role and account status are protected.</p>}
        {user && (user.is_deleted || user.separation_date && user.separation_date <= new Date().toISOString().slice(0, 10)) && <p className="text-sm text-amber-800">Restore the employee record or end the separation in Human Resources before activating this account.</p>}
        {role === "user" ? <fieldset disabled={busy || !!review} className="space-y-3">
          <legend className="mb-2 font-semibold">Module & action access <span className="text-sm font-normal text-slate-500">{assignedCount} of 36 actions/reports</span></legend>
          <p className="text-sm text-slate-600">A disabled module denies all its actions. New users start without access.</p>
          {PERMISSION_GROUPS.map((group) => {
            const enabled = modules[group.key] && rights.includes(group.view);
            return <fieldset key={group.key} className="rounded-lg border border-slate-200 p-4">
              <legend className="px-1 text-sm font-semibold">{group.label}</legend>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex min-h-10 items-center gap-2 text-sm font-medium"><input type="checkbox" checked={enabled} onChange={(event) => toggleGroup(group, event.target.checked)} /> Enable module / view</label>
                <button className={button} type="button" onClick={() => toggleGroup(group, true, true)}>All<span className="sr-only"> {group.label} rights</span></button>
                <button className={button} type="button" onClick={() => toggleGroup(group, false)}>None<span className="sr-only"> of {group.label}</span></button>
              </div>
              <div className="mt-2 grid gap-x-4 sm:grid-cols-2">
                {Object.entries(group.items).map(([code, label]) => <label key={code} className={`flex min-h-10 items-center gap-2 text-sm ${enabled ? "" : "text-slate-500"}`}>
                  <input type="checkbox" checked={rights.includes(code)} disabled={!enabled} onChange={(event) => setRights((previous) => event.target.checked ? [...previous, code] : previous.filter((value) => value !== code))} />{label}
                </label>)}
              </div>
            </fieldset>;
          })}
        </fieldset> : <p className="rounded-lg bg-slate-50 p-4 text-sm">Active administrators have all module and action rights. Only superadmins can view the system audit log.</p>}
        {review && <div className="rounded-lg border border-teal-200 bg-teal-50 p-4 text-sm" role="status">
          Confirm {user ? "changes to" : "creation of"} <strong>{name}</strong>: {role}, {status}{role === "user" ? `, ${assignedCount} enabled actions/reports` : ""}.
        </div>}
        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <div className="flex flex-wrap gap-3">
          <button className={primary} disabled={busy || registrationUncertain || !!user && email !== user.email} type="submit">{busy ? "Saving…" : review ? "Confirm & save" : "Review changes"}</button>
          {review && <button className={button} disabled={busy || registrationUncertain} onClick={() => setReview(null)} type="button">Keep editing</button>}
          <button className={button} disabled={busy} onClick={onClose} type="button">Cancel</button>
        </div>
      </form>
    </dialog>
  );
}

function StatusConfirmation({ change, request, onClose, onSaved }) {
  const dialog = useUserDialog(change.opener);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function confirm(event) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const result = await request(`/api/users/${encodeURIComponent(change.user.id)}`, {
        method: change.action === "resend" ? "PUT" : change.action ? "POST" : "PATCH",
        body: JSON.stringify({ ...(change.action ? { action: change.action } : { account_status: change.status }), expectedVersion: change.user.access_version }),
      });
      onSaved(result.message || `Account ${change.status === "active" ? "activated" : change.status}.`);
    } catch (failure) {
      if (failure.approved) onSaved(failure.message, true);
      else setError(failure.message);
    } finally { setBusy(false); }
  }
  return <dialog ref={dialog} aria-labelledby="status-confirm-title" className="m-auto w-[min(28rem,95vw)] rounded-xl border border-slate-300 bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-950/50"
    onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
    <form className="space-y-4" onSubmit={confirm}>
      <h2 className="text-lg font-bold" id="status-confirm-title">{change.label} account?</h2>
      <p className="break-words text-sm">{change.action === "approve" || change.action === "resend"
        ? `Email a one-time password setup link to ${change.user.email}. ERP access remains pending until setup is complete.`
        : `${change.user.name || change.user.email} will be marked ${change.status}. ${change.status === "active" ? "The account can use its assigned module rights." : "Existing sessions will lose access to protected modules."}`}</p>
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      <div className="flex gap-3"><button className={primary} type="submit" disabled={busy}>{busy ? "Saving…" : `Confirm ${change.label.toLowerCase()}`}</button><button className={button} type="button" disabled={busy} onClick={onClose}>Cancel</button></div>
    </form>
  </dialog>;
}

export default function UserManagement() {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [actor, setActor] = useState(null);
  const [users, setUsers] = useState([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [filters, setFilters] = useState({ search: "", status: "all" });
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [sessionAttempt, setSessionAttempt] = useState(0);
  const [state, setState] = useState("loading");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [noticeWarning, setNoticeWarning] = useState(false);
  const [editor, setEditor] = useState(null);
  const [opening, setOpening] = useState(false);
  const [confirmation, setConfirmation] = useState(null);

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseClient();
    if (!supabase) { setState("error"); setError("User management is not configured."); return; }
    setState("loading"); setError("");
    supabase.auth.getSession().then(({ data, error: failure }) => {
      if (!active) return;
      if (failure) { setState("error"); setError("Your session could not be loaded. Check your connection and retry."); return; }
      if (!data.session) { router.replace("/login"); return; }
      setToken(data.session.access_token);
    }).catch(() => { if (active) { setState("error"); setError("Your session could not be loaded."); } });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active || event === "INITIAL_SESSION") return;
      if (session) setToken(session.access_token); else router.replace("/login");
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, [router, sessionAttempt]);

  async function request(url, options = {}) {
    const response = await fetch(url, { cache: "no-store", ...options, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...options.headers } });
    const result = await response.json();
    if (response.status === 401) router.replace("/login");
    if (!response.ok) { const failure = new Error(result.error || "The request failed."); failure.status = response.status; failure.registeredUserId = result.registeredUserId; failure.approved = result.approved; throw failure; }
    return result;
  }

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    async function load() {
      setState((previous) => previous === "ready" || previous === "refreshing" ? "refreshing" : "loading"); setError("");
      try {
        const params = new URLSearchParams({ ...filters, page: String(page), pageSize: "25" });
        const response = await fetch(`/api/users?${params}`, { cache: "no-store", signal: controller.signal, headers: { Authorization: `Bearer ${token}` } });
        const result = await response.json();
        if (response.status === 401) { router.replace("/login"); return; }
        if (!response.ok) throw new Error(result.error || "Users could not be loaded.");
        setUsers(result.users); setTotal(result.total); setActor(result.actor); setState("ready");
      } catch (failure) { if (failure.name !== "AbortError") { setState("error"); setError(failure.message); } }
    }
    load(); return () => controller.abort();
  }, [token, filters, page, reload, router]);

  async function edit(user, opener) {
    setOpening(true); setError("");
    try { setEditor({ ...await request(`/api/users/${encodeURIComponent(user.id)}`), opener }); }
    catch (failure) { setError(failure.message); }
    finally { setOpening(false); }
  }
  function saved(message, warning = false) { setEditor(null); setConfirmation(null); setNotice(message); setNoticeWarning(warning); setReload((value) => value + 1); }
  const pageCount = Math.max(1, Math.ceil(total / 25));
  const ready = state === "ready" || state === "refreshing";
  return <main className="erp-page min-h-screen px-5 py-6 text-slate-900 sm:px-8">
    <div className="erp-page-content mx-auto max-w-6xl space-y-5">
      <header className="erp-page-header flex flex-wrap items-start justify-between gap-4">
        <div><h1 className="text-2xl font-semibold">User management</h1><p className="mt-2 text-sm text-slate-600">Review registrations and control who can use each module.</p></div>
        {actor && ready && <button className={primary} type="button" onClick={(event) => setEditor({ user: null, opener: event.currentTarget })}>Add user</button>}
      </header>
      {notice && <p role={noticeWarning ? "alert" : "status"} className={`rounded-lg p-4 text-sm ${noticeWarning ? "bg-amber-50 text-amber-900" : "bg-emerald-50 text-emerald-800"}`}>{notice}</p>}
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-4 text-sm text-rose-800">{error}</p>}
      {actor && <details className="text-sm text-slate-600">
        <summary className="cursor-pointer font-medium">Account management rules</summary>
        <p className="mt-2 max-w-3xl">{actor.role === "superadmin" ? "You can approve registrations, manage all accounts and assign roles. Your own role and status are protected." : "You can manage User profiles and rights. Superadmin accounts are hidden; other Admin accounts are read only. A superadmin approves registrations."}</p>
      </details>}
      <section className="erp-table-panel bg-white" aria-busy={state === "loading" || state === "refreshing"}>
        <div className="erp-toolbar flex flex-wrap items-end justify-between gap-4 p-4">
          <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); setPage(1); setFilters({ search: search.trim(), status }); }}>
            <label className="grid gap-1 text-sm font-medium" htmlFor="user-search">Search users<input className={control} id="user-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name or email" maxLength={100} /></label>
            <label className="grid gap-1 text-sm font-medium" htmlFor="user-status">Status<select className={control} id="user-status" value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">All statuses</option>{ACCOUNT_STATUSES.map((value) => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}</select></label>
            <button className={button} type="submit">Search</button>
            <button className={button} type="button" onClick={() => { setSearch(""); setStatus("pending"); setPage(1); setFilters({ search: "", status: "pending" }); }}>Pending approvals</button>
          </form>
        </div>
        {(state === "loading" || state === "refreshing") && <p role="status" className="p-6 text-sm text-slate-600">Loading user accounts…</p>}
        {state === "error" && <div className="p-6"><button className={button} onClick={() => token ? setReload((value) => value + 1) : setSessionAttempt((value) => value + 1)} type="button">Retry</button></div>}
        {ready && <>
          <div className="relative overflow-x-auto"><table className="w-full text-left text-sm">
            <caption className="sr-only">Registered accounts, roles, approval status and available actions</caption>
            <thead className="text-slate-600"><tr>{["Account", "Role", "Status", "Actions"].map((label) => <th className="px-4 py-3" scope="col" key={label}>{label}</th>)}</tr></thead>
            <tbody>{users.length === 0 ? <tr><td colSpan={4} className="p-6 text-slate-600">No accounts match these filters.</td></tr> : users.map((user) => {
              const editable = canManageTarget(actor, user);
              const self = actor.id === user.id;
              return <tr key={user.id} className="border-t border-slate-100">
                <th scope="row" className="max-w-xs break-words px-4 py-4 font-semibold">
                  {user.name || "Name not supplied"}{self && <span className="ml-2 text-xs font-normal text-slate-500">You</span>}
                  <span className="record-secondary mt-1 block text-sm font-normal text-slate-600">{user.email}</span>
                  <details className="mt-2 font-normal">
                    <summary className="cursor-pointer text-sm text-slate-600">Account details<span className="sr-only"> for {user.email}</span></summary>
                    <dl className="record-secondary mt-3 grid gap-2 text-sm text-slate-600">
                      <div><dt className="font-medium">Linked employee</dt><dd>{user.empno || "—"}</dd></div>
                      <div><dt className="font-medium">Registered</dt><dd>{user.created_at ? new Date(user.created_at).toLocaleString() : "—"}</dd></div>
                      <div><dt className="font-medium">Approved</dt><dd>{user.approved_at ? new Date(user.approved_at).toLocaleString() : "—"}</dd></div>
                      <div><dt className="font-medium">Password setup</dt><dd>{user.password_setup_required ? "Required" : "Not required"}</dd></div>
                    </dl>
                  </details>
                </th>
                <td className="px-4 py-4 capitalize">{user.role}</td>
                <td className="px-4 py-4"><span className={`rounded-full px-2 py-1 text-xs font-semibold capitalize ${user.account_status === "active" ? "bg-emerald-50 text-emerald-800" : user.account_status === "pending" ? "bg-amber-50 text-amber-800" : "bg-rose-50 text-rose-800"}`}>{user.account_status}</span>{user.account_status === "pending" && user.approved_at && <p className="mt-2 text-xs text-slate-500">Approved · awaiting password setup</p>}</td>
                <td className="px-4 py-3"><div className="row-actions flex flex-wrap gap-2">
                  {editable && <button type="button" className={button} disabled={opening} onClick={(event) => edit(user, event.currentTarget)}>Edit{user.role === "user" ? " & rights" : ""}<span className="sr-only"> for {user.email}</span></button>}
                  {actor.role === "superadmin" && editable && !self && ["pending", "disapproved"].includes(user.account_status) && <>
                    {user.approved_at ? <button type="button" className={button} onClick={(event) => setConfirmation({ user, label: "Send setup link", action: "resend", opener: event.currentTarget })}>Send setup link</button> : <button type="button" className={button} onClick={(event) => setConfirmation({ user, label: "Approve", action: "approve", opener: event.currentTarget })}>Approve</button>}
                    {user.account_status !== "disapproved" && <button type="button" className={button} onClick={(event) => setConfirmation({ user, label: "Disapprove", status: "disapproved", action: "disapprove", opener: event.currentTarget })}>Disapprove</button>}
                  </>}
                  {editable && !self && ["active", "blocked"].includes(user.account_status) && <button type="button" className={button} onClick={(event) => setConfirmation({ user, label: user.account_status === "blocked" ? "Unblock" : "Block", status: user.account_status === "blocked" ? "active" : "blocked", opener: event.currentTarget })}>{user.account_status === "blocked" ? "Unblock" : "Block"}</button>}
                  {!editable && <span className="text-slate-500">Read only</span>}
                </div></td>
              </tr>;
            })}</tbody>
          </table></div>
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm"><p aria-live="polite">{total} accounts · Page {page} of {pageCount}</p><div className="flex gap-2"><button type="button" className={button} disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</button><button type="button" className={button} disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)}>Next</button></div></div>
        </>}
      </section>
      {editor && <UserEditor detail={editor} actor={actor} opener={editor.opener} request={request} onClose={() => setEditor(null)} onSaved={saved} />}
      {confirmation && <StatusConfirmation change={confirmation} request={request} onClose={() => setConfirmation(null)} onSaved={saved} />}
    </div>
  </main>;
}
