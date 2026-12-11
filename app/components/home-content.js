"use client";

import Link from "next/link";
import { availableWorkspaces, WORKSPACE_GROUPS } from "../lib/navigation.mjs";
import { useWorkspaceAccess } from "./app-shell";
import WorkspaceIcon, { HopeMark } from "./workspace-icon";
import DashboardSummary from "./dashboard-summary";

const PUBLIC_AREAS = [
  ["Customers", "Accounts, addresses and payment terms."],
  ["Products", "The catalogue and its dated price history."],
  ["Human resources", "Employee records, departments, jobs and assignments."],
  ["Sales", "Transactions, line items, payments and balances."],
  ["Reports", "Sales rankings, master lists and employment history."],
  ["User management", "Account approvals, roles and individual rights."],
];

function PublicHome() {
  return <main className="public-home">
    <header className="public-header"><Link href="/" className="auth-brand"><HopeMark />Hope Inc.</Link><Link href="/login" className="button-secondary">Sign in<WorkspaceIcon name="arrow" /></Link></header>
    <div className="public-layout">
      <section className="public-intro"><h1>A little clarity.<br />A better workday.</h1><p>Meet Hope, your connected workspace for customers, products, people and sales. Keep the details together. See what matters.</p><div className="public-actions"><Link href="/login" className="button-primary">Open your workspace<WorkspaceIcon name="arrow" /></Link><Link href="/register" className="quiet-link">Request an account</Link></div><p className="public-approval">New accounts are reviewed by a Superadmin before workspace access is granted.</p>
        <details className="public-roles"><summary>How workspace access works</summary><dl><div><dt>Superadmin</dt><dd>Approves accounts, assigns administrators and reviews the audit log.</dd></div><div><dt>Administrator</dt><dd>Manages business records and the rights of ordinary team members.</dd></div><div><dt>Team member</dt><dd>Opens assigned modules and performs the actions granted to their account.</dd></div></dl></details>
      </section>
      <section className="public-directory"><h2>Everything has its place.</h2><dl>{PUBLIC_AREAS.map(([name, description]) => <div key={name}><dt>{name}</dt><dd>{description}</dd></div>)}</dl><p>One connected business. The right access for every person.</p></section>
    </div>
    <footer className="public-footer">Hope Inc. ERP · Company workspace</footer>
  </main>;
}

export default function HomeContent() {
  const access = useWorkspaceAccess();
  if (!access?.session) return <PublicHome />;
  const workspaces = availableWorkspaces(access?.modules);
  const role = { superadmin: "Superadmin", admin: "Administrator", user: "Team member" }[access?.profile?.role] || "Team member";
  const groupDescriptions = { Business: "From first order to final payment.", People: "The people and teams behind the work.", Administration: "A clear view, with the right controls." };

  return <main className="erp-page overview-page">
    <header className="overview-heading"><div><h1>Overview</h1><p>A clear start to your workday.</p></div>{access?.modules?.sales && <Link href="/sales" className="button-primary" prefetch={false}>Open sales<WorkspaceIcon name="arrow" /></Link>}</header>
    <DashboardSummary session={access.session} modules={access.modules} />
    <section className="overview-work" aria-labelledby="workspaces-title">
      <div className="section-heading"><h2 id="workspaces-title">Where would you like to begin?</h2><span>Your workspaces</span></div>
      <div className="workspace-directory">
        {WORKSPACE_GROUPS.map((group) => {
          const items = workspaces.filter((item) => item.group === group);
          return items.length > 0 && <section key={group} className="workspace-section" aria-label={group}><h3>{group}</h3><p className="workspace-group-description">{groupDescriptions[group]}</p><div className="workspace-list">{items.map((item) => <Link key={item.id} href={item.href} prefetch={false} className="workspace-row"><WorkspaceIcon name={item.icon} /><span><strong>{item.label}</strong><small>{item.description}</small></span><WorkspaceIcon name="arrow" /></Link>)}</div></section>;
        })}
        {workspaces.length === 0 && <section className="empty-workspace"><h2>Your workspace is ready for access</h2><p>Your account is active. Ask an administrator to assign the modules and action rights needed for your work.</p><button type="button" className="button-secondary" onClick={access?.refreshAccess}>Refresh access</button></section>}
      </div>
    </section>
    <footer className="overview-footer">
      <div className="workspace-note"><h2>Connected from sale to collection</h2><p>Customer accounts and dated product prices flow into sales. Payments keep balances up to date.</p></div>
      <details className="account-summary"><summary>Your account <span>{role} · Active</span></summary><dl><div><dt>Name</dt><dd>{access?.profile?.name || "—"}</dd></div><div><dt>Email</dt><dd>{access?.profile?.email || access?.session?.user?.email || "—"}</dd></div><div><dt>Role</dt><dd>{role}</dd></div><div><dt>Account</dt><dd><span className="account-active">Active</span></dd></div></dl><button type="button" className="quiet-button" onClick={access?.refreshAccess}>Refresh access</button></details>
    </footer>
  </main>;
}
