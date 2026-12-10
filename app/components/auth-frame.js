import Link from "next/link";
import { HopeMark } from "./workspace-icon";

export default function AuthFrame({ title, description, children, footer }) {
  return <main className="auth-frame">
    <aside className="auth-story" aria-label="About Hope Inc.">
      <Link href="/" className="auth-brand"><HopeMark />Hope Inc.</Link>
      <h2>The whole business.<br />A clearer view.</h2>
      <p>Keep your customers, products, people and sales connected, with the right access for every member of the team.</p>
      <div className="auth-flow"><span><strong>Business</strong>Sales & accounts</span><span><strong>People</strong>Teams & roles</span><span><strong>Clarity</strong>Reports & history</span></div>
    </aside>
    <section className="auth-card"><h1>{title}</h1><p className="auth-intro">{description}</p>{children}{footer && <p className="auth-footer">{footer}</p>}</section>
  </main>;
}
