"use client";

export default function ErrorPage({ reset }) {
  return <main className="erp-page min-h-screen px-5 py-10 text-slate-900 sm:px-8">
    <div className="erp-page-content mx-auto max-w-xl space-y-4" role="alert">
      <h1 className="text-2xl font-bold">This page could not be loaded</h1>
      <p className="text-slate-600">Try again. If the problem continues, return to the dashboard.</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" className="button-primary rounded-lg px-4 py-2 font-semibold" onClick={reset}>Try again</button>
        <a className="rounded-lg border border-slate-300 px-4 py-2 font-semibold" href="/">Dashboard</a>
      </div>
    </div>
  </main>;
}
