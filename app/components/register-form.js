"use client";

import { useState } from "react";
import Link from "next/link";

const maximumNameLength = 50;

export default function RegisterForm() {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notice, setNotice] = useState(null);

  async function handleSubmit(event) {
    event.preventDefault();
    setNotice(null);

    const form = event.currentTarget;
    const formData = new FormData(form);
    const email = String(formData.get("email") || "").trim();
    const firstName = String(formData.get("first-name") || "").trim();
    const lastName = String(formData.get("last-name") || "").trim();

    if (!firstName || !lastName || firstName.length > maximumNameLength || lastName.length > maximumNameLength) {
      setNotice({ type: "error", message: `Enter your first and last name, up to ${maximumNameLength} characters each.` });
      return;
    }
    if (`${firstName} ${lastName}`.length > 100) {
      setNotice({ type: "error", message: "Keep your combined first and last name within 100 characters, including the space." });
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ firstName, lastName, email }),
        cache: "no-store",
      });
      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        setNotice({ type: "error", message: result.error || "We couldn't create your account. Please try again." });
        return;
      }

      setNotice({
        type: "success",
        message: result.message || "Check your email to confirm your address.",
      });
      form.reset();
    } catch {
      setNotice({
        type: "error",
        message: "We couldn't reach the sign-in service. Check your connection and try again.",
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form className="mt-8 space-y-5" onSubmit={handleSubmit}>
      <p className="text-sm leading-6 text-slate-600">
        You won’t choose a password here. After registering, confirm your email, then wait for Superadmin approval and a one-time password setup email. Use that link to choose your password, then use the same email and password after signing out.
      </p>
      <div className="grid grid-cols-2 gap-4">
        <div><label className="block text-sm font-medium text-slate-700" htmlFor="register-first-name">First name</label><input className="mt-2 block w-full rounded-lg border border-slate-300 px-3 py-2.5" id="register-first-name" name="first-name" autoComplete="given-name" required maxLength={maximumNameLength} /></div>
        <div><label className="block text-sm font-medium text-slate-700" htmlFor="register-last-name">Last name</label><input className="mt-2 block w-full rounded-lg border border-slate-300 px-3 py-2.5" id="register-last-name" name="last-name" autoComplete="family-name" required maxLength={maximumNameLength} /></div>
      </div>
      <div>
        <label
          className="block text-sm font-medium text-slate-700"
          htmlFor="register-email"
        >
          Email
        </label>
        <input
          autoComplete="email"
          className="mt-2 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-950 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
          id="register-email"
          name="email"
          required
          type="email"
        />
      </div>

      {notice && (
        <p
          aria-live="polite"
          className={`rounded-lg px-4 py-3 text-sm ${
            notice.type === "success"
              ? "bg-emerald-50 text-emerald-800"
              : "bg-rose-50 text-rose-800"
          }`}
          role={notice.type === "error" ? "alert" : "status"}
        >
          {notice.message}
        </p>
      )}

      <button
        className="flex w-full justify-center rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-200 disabled:cursor-not-allowed disabled:opacity-60"
        disabled={isSubmitting}
        type="submit"
      >
        {isSubmitting ? "Creating account..." : "Create account"}
      </button>
      <p className="text-center text-sm text-slate-600">
        Already have an account?{" "}
        <Link className="font-semibold text-indigo-600 hover:text-indigo-500" href="/login">
          Sign in
        </Link>
      </p>
    </form>
  );
}
