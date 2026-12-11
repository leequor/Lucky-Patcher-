"use client";

import { useEffect, useRef } from "react";

export default function HrConfirmDialog({ title, description, action, busy, error, onCancel, onConfirm, children }) {
  const dialog = useRef(null);
  useEffect(() => {
    const opener = document.activeElement;
    dialog.current.showModal();
    return () => { if (opener?.isConnected) opener.focus(); };
  }, []);
  return (
    <dialog ref={dialog} className="m-auto w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-950/40"
      aria-labelledby="hr-confirm-title" aria-describedby="hr-confirm-description" aria-busy={busy}
      onCancel={(event) => { event.preventDefault(); if (!busy) onCancel(); }}>
      <form onSubmit={(event) => { event.preventDefault(); if (!busy) onConfirm(); }}>
        <h2 id="hr-confirm-title" className="text-lg font-semibold">{title}</h2>
        <p id="hr-confirm-description" className="mt-2 text-sm text-slate-600">{description}</p>
        {children}
        {error && <p className="mt-3 text-sm text-rose-700" role="alert">{error}</p>}
        <div className="mt-5 flex justify-end gap-3">
          <button type="button" autoFocus disabled={busy} className="rounded-lg border px-4 py-2" onClick={onCancel}>Cancel</button>
          <button type="submit" disabled={busy} className="rounded-lg bg-slate-900 px-4 py-2 text-white disabled:opacity-60">{busy ? "Working..." : action}</button>
        </div>
      </form>
    </dialog>
  );
}
