"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { availableWorkspaces, WORKSPACE_GROUPS, WORKSPACES } from "../lib/navigation.mjs";
import { getSupabaseClient } from "./supabase-client";
import WorkspaceIcon, { HopeMark } from "./workspace-icon";

const AccessContext = createContext(null);
const PUBLIC_PATHS = new Set(["/login", "/register", "/forgot-password", "/reset-password"]);

export function useWorkspaceAccess() {
  return useContext(AccessContext);
}

function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => setDark(document.documentElement.dataset.theme === "dark"), []);

  function toggle() {
    const next = !dark;
    document.documentElement.dataset.theme = next ? "dark" : "light";
    setDark(next);
    try { localStorage.setItem("hope-theme", next ? "dark" : "light"); } catch { /* Theme still works when storage is unavailable. */ }
  }

  return <button type="button" className="shell-icon-button" onClick={toggle} aria-label={dark ? "Use light theme" : "Use dark theme"} aria-pressed={dark}><WorkspaceIcon name="sun" /></button>;
}

export default function AppShell({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const isPublic = PUBLIC_PATHS.has(pathname);
  const [session, setSession] = useState(null);
  const [access, setAccess] = useState(null);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const [reload, setReload] = useState(0);
  const [query, setQuery] = useState("");
  const menu = useRef(null);
  const finder = useRef(null);
  const current = WORKSPACES.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`));

  useEffect(() => {
    if (isPublic) return;
    let active = true;
    setError("");
    const supabase = getSupabaseClient();
    if (!supabase) {
      if (pathname !== "/") setError("Sign in is temporarily unavailable. Please contact your administrator.");
      setChecking(false);
      return;
    }
    function update(nextSession) {
      if (!active) return;
      setSession(nextSession);
      if (!nextSession) {
        setAccess(null);
        setChecking(false);
        if (pathname !== "/") router.replace("/login");
      }
    }
    let authChanged = false;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      // Initial recovery can emit null on a temporary refresh failure. The
      // explicit read below distinguishes that error from a missing session.
      if (event === "INITIAL_SESSION") return;
      authChanged = true;
      update(nextSession);
    });
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active || authChanged) return;
      if (sessionError) throw sessionError;
      update(data.session);
    }).catch(() => {
      if (active && !authChanged) { setAccess(null); setError("We couldn't check your sign-in status. Please try again."); setChecking(false); }
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, [isPublic, pathname, reload, router]);

  useEffect(() => {
    if (isPublic || !session?.access_token) return;
    const controller = new AbortController();
    setChecking(true);
    setAccess(null);
    setError("");
    fetch("/api/session", { cache: "no-store", headers: { Authorization: `Bearer ${session.access_token}` }, signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (controller.signal.aborted) return;
        if (response.status === 401) { setSession(null); router.replace("/login"); return; }
        if (!response.ok) throw new Error(result.error || "Your workspace access could not be checked.");
        setAccess(result);
        setChecking(false);
      }).catch((failure) => {
        if (controller.signal.aborted) return;
        setError(failure.message || "Your workspace access could not be checked.");
        setChecking(false);
      });
    return () => controller.abort();
  }, [isPublic, session?.access_token, reload, router]);

  useEffect(() => {
    menu.current?.close();
    finder.current?.close();
    setQuery("");
  }, [pathname]);

  useEffect(() => {
    if (isPublic) return;
    function shortcut(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (!finder.current?.open) finder.current?.showModal();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [isPublic]);

  async function signOut() {
    setSigningOut(true);
    setError("");
    try {
      const supabase = getSupabaseClient();
      if (!supabase) throw new Error("Sign out is currently unavailable. Please try again.");
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) throw signOutError;
      setSession(null);
      setAccess(null);
      router.replace("/login");
      router.refresh();
    } catch {
      setError("We couldn't sign you out. Please try again.");
    } finally { setSigningOut(false); }
  }

  const profile = access?.profile;
  const workspaces = availableWorkspaces(access?.modules);
  const displayName = profile?.name || session?.user?.email || "Your account";
  const roleLabel = { superadmin: "Superadmin", admin: "Administrator", user: "Team member" }[profile?.role] || "Hope Inc. workspace";
  const active = profile?.account_status === "active";
  const moduleDenied = current && access?.modules?.[current.id] !== true;
  const context = { session, ...access, refreshAccess: () => setReload((value) => value + 1) };

  function navigation(close) {
    return <nav aria-label="Main navigation" className="shell-nav">
      <Link href="/" prefetch={false} className={`shell-nav-link ${pathname === "/" ? "is-current" : ""}`} aria-current={pathname === "/" ? "page" : undefined} onClick={close}><WorkspaceIcon name="overview" />Overview</Link>
      {WORKSPACE_GROUPS.map((group) => {
        const items = workspaces.filter((item) => item.group === group);
        return items.length > 0 && <div className="shell-nav-group" key={group}><p>{group}</p>{items.map((item) => <Link key={item.id} href={item.href} prefetch={false} onClick={close} className={`shell-nav-link ${current?.id === item.id ? "is-current" : ""}`} aria-current={current?.id === item.id ? "page" : undefined}><WorkspaceIcon name={item.icon} />{item.label}</Link>)}</div>;
      })}
    </nav>;
  }

  if (isPublic || (pathname === "/" && !session)) return <div className="auth-shell"><div className="auth-theme"><ThemeToggle /></div>{children}</div>;

  return <AccessContext.Provider value={context}>
    <div className="erp-shell">
      <a className="skip-link" href="#workspace-content">Skip to workspace</a>
      <aside className="shell-sidebar">
        <Link href="/" className="shell-brand" prefetch={false}><HopeMark /><span>Hope Inc.<small>Enterprise workspace</small></span></Link>
        <div className="shell-workspace"><span className="workspace-dot" />Your company, connected.</div>
        {navigation()}
        <div className="shell-account"><span className="account-initial" aria-hidden="true">{displayName.slice(0, 1).toUpperCase()}</span><span className="account-copy"><strong>{displayName}</strong><small>{roleLabel}</small></span><button type="button" className="shell-icon-button" onClick={signOut} disabled={signingOut} aria-label={signingOut ? "Signing out" : "Sign out"}><WorkspaceIcon name="logout" /></button></div>
      </aside>

      <header className="shell-topbar">
        <button type="button" className="shell-icon-button mobile-menu-button" aria-label="Open navigation" onClick={() => menu.current?.showModal()}><WorkspaceIcon name="menu" /></button>
        <p className="shell-breadcrumb">Hope Inc.<span aria-hidden="true">/</span><strong>{current?.label || "Overview"}</strong></p>
        <button type="button" className="shell-finder-button" onClick={() => finder.current?.showModal()}><WorkspaceIcon name="search" /><span>Find a workspace</span><kbd>Ctrl K</kbd></button>
        <ThemeToggle />
      </header>

      <div id="workspace-content" className="erp-canvas" tabIndex={-1}>
        {checking ? <main className="shell-state" aria-busy="true"><h1>Opening your workspace</h1><p role="status">Checking your account and access rights…</p></main> : error ? <main className="shell-state"><h1>Workspace unavailable</h1><p role="alert">{error}</p><div className="shell-state-actions"><button type="button" className="button-primary" onClick={() => setReload((value) => value + 1)}>Try again</button><button type="button" className="button-secondary" disabled={signingOut} onClick={signOut}>Sign out</button></div></main> : !active ? <main className="shell-state"><h1>{profile?.account_status === "pending" ? "Your account is awaiting approval" : "Your account is unavailable"}</h1><p>{profile?.account_status === "pending" ? "A Superadmin needs to approve your account before you can enter the workspace." : "Contact your administrator to review your account access."}</p><p className="account-email">{session?.user?.email}</p><button type="button" className="button-secondary" onClick={() => setReload((value) => value + 1)}>Check account status</button></main> : moduleDenied ? <main className="shell-state"><h1>{current.label} access unavailable</h1><p role="alert">This area has not been assigned to your account. Ask an administrator to review your access.</p><Link href="/" className="button-secondary">Return to overview</Link></main> : <div className="erp-content">{children}</div>}
      </div>

      <dialog ref={menu} className="shell-menu-dialog" aria-labelledby="navigation-title" onClick={(event) => { if (event.target === event.currentTarget) menu.current?.close(); }}>
        <div className="dialog-heading"><h2 id="navigation-title">Hope Inc.</h2><button type="button" className="shell-icon-button" aria-label="Close navigation" onClick={() => menu.current?.close()}><WorkspaceIcon name="close" /></button></div>
        {navigation(() => menu.current?.close())}
        <button type="button" className="button-secondary" disabled={signingOut} onClick={signOut}>Sign out</button>
      </dialog>

      <dialog ref={finder} className="shell-finder-dialog" aria-labelledby="finder-title" onClick={(event) => { if (event.target === event.currentTarget) finder.current?.close(); }}>
        <div className="dialog-heading"><h2 id="finder-title">Find a workspace</h2><button type="button" className="shell-icon-button" aria-label="Close workspace search" onClick={() => finder.current?.close()}><WorkspaceIcon name="close" /></button></div>
        <label className="finder-label" htmlFor="workspace-search">Search your available workspaces</label>
        <input id="workspace-search" autoComplete="off" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Customers, reports, employees…" />
        <div className="finder-results">{availableWorkspaces(access?.modules, query).map((item) => <Link href={item.href} key={item.id} prefetch={false} onClick={() => finder.current?.close()}><WorkspaceIcon name={item.icon} /><span><strong>{item.label}</strong><small>{item.description}</small></span><WorkspaceIcon name="arrow" /></Link>)}{availableWorkspaces(access?.modules, query).length === 0 && <p role="status">No available workspaces match your search.</p>}</div>
      </dialog>
    </div>
  </AccessContext.Provider>;
}
