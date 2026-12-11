"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseClient } from "./supabase-client";
import { isRecoveryLink, verifyRecoverySession } from "../lib/recovery-link.mjs";

const minimumPasswordLength = 6;
const setupMinimumPasswordLength = 8;
const maximumSetupPasswordLength = 128;
const invalidLinkMessage =
  "This reset link is invalid, expired, or already used. Request a new one.";

function getRecoveryAccessToken(href) {
  return new URLSearchParams(new URL(href).hash.slice(1)).get("access_token");
}

export default function ResetPasswordForm({ isInitialSetup = false } = {}) {
  const router = useRouter();
  const [isCheckingLink, setIsCheckingLink] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [linkIsValid, setLinkIsValid] = useState(false);
  const [notice, setNotice] = useState(null);
  const [showPassword, setShowPassword] = useState(false);
  const [setupToken, setSetupToken] = useState(null);
  const [setupAccessToken, setSetupAccessToken] = useState(null);
  const [retrySetupLink, setRetrySetupLink] = useState(null);
  const [recoveryClient, setRecoveryClient] = useState(null);
  const invalidMessage = isInitialSetup
    ? "This setup link is invalid, expired, or already used. Ask your Superadmin for a new setup email."
    : invalidLinkMessage;
  const unavailableMessage = isInitialSetup
    ? "Password setup is temporarily unavailable. Please contact your administrator."
    : "Password reset is temporarily unavailable. Please contact your administrator.";
  const verificationFailureMessage = isInitialSetup
    ? "We couldn't verify this setup link. Ask your Superadmin for a new setup email and try again."
    : "We couldn't verify this reset link. Request a new one and try again.";

  useEffect(() => {
    let active = true;
    const recoveryUrl = window.location.href;
    const recoveryUrlObject = new URL(recoveryUrl);
    const hasSetupToken = recoveryUrlObject.searchParams.has("setup_token");
    const token = recoveryUrlObject.searchParams.get("setup_token");
    if (!isRecoveryLink(recoveryUrl)) {
      setNotice({
        type: "error",
        message: invalidMessage,
      });
      setIsCheckingLink(false);
      return () => {
        active = false;
      };
    }

    const recoveryAccessToken = getRecoveryAccessToken(recoveryUrl);
    async function checkSetupLink() {
      setIsCheckingLink(true);
      setNotice(null);
      try {
        const response = await fetch(
          `/api/users/setup/verify?token=${encodeURIComponent(token)}`,
          {
            cache: "no-store",
            headers: {
              Authorization: `Bearer ${recoveryAccessToken}`,
            },
          },
        );
        const result = await response.json().catch(() => ({}));
        if (!active) {
          return;
        }
        if (!response.ok || result.valid !== true) {
          const pending = result.pending === true;
          setRetrySetupLink(pending ? () => checkSetupLink : null);
          setNotice({
            type: pending ? "pending" : "error",
            message: result.error || (pending
              ? "Your setup link is still being prepared. Check again shortly."
              : invalidMessage),
          });
          return;
        }
        setSetupToken(token);
        setSetupAccessToken(recoveryAccessToken);
        setRetrySetupLink(null);
        setLinkIsValid(true);
      } catch {
        if (active) {
          setRetrySetupLink(null);
          setNotice({
            type: "error",
            message: verificationFailureMessage,
          });
        }
      } finally {
        if (active) {
          setIsCheckingLink(false);
        }
      }
    }

    async function checkRecovery() {
      const client = await getSupabaseClient({ recoveryUrl });
      if (!active) return null;
      if (!client) {
        setNotice({ type: "error", message: unavailableMessage });
        setIsCheckingLink(false);
        return null;
      }
      recoveryUrlObject.hash = "";
      window.history?.replaceState(window.history.state, "", recoveryUrlObject.pathname + recoveryUrlObject.search);
      setRecoveryClient(client);
      return verifyRecoverySession(recoveryUrl, client.auth);
    }

    checkRecovery()
      .then(async (valid) => {
        if (!active || valid === null) {
          return;
        }

        if (!valid || (hasSetupToken && !/^[A-Za-z0-9_-]{43}$/.test(token || ""))) {
          setNotice({
            type: "error",
            message: invalidMessage,
          });
          setIsCheckingLink(false);
          return;
        }

        if (hasSetupToken) {
          await checkSetupLink();
          return;
        }
        setLinkIsValid(true);
        setIsCheckingLink(false);
      })
      .catch(() => {
        if (active) {
          setNotice({
            type: "error",
            message: verificationFailureMessage,
          });
          setIsCheckingLink(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    setNotice(null);

    const formData = new FormData(event.currentTarget);
    const password = String(formData.get("password") || "");
    const confirmation = formData.get("confirm-password");
    const isSetup = setupToken !== null;
    const minimumLength = isSetup ? setupMinimumPasswordLength : minimumPasswordLength;

    if (password.length < minimumLength || (isSetup && password.length > maximumSetupPasswordLength)) {
      setNotice({
        type: "error",
        message: isSetup
          ? `Choose an initial password with ${setupMinimumPasswordLength}–${maximumSetupPasswordLength} characters.`
          : `Choose a password with at least ${minimumLength} characters.`,
      });
      return;
    }

    if (password !== confirmation) {
      setNotice({ type: "error", message: "The passwords do not match." });
      return;
    }

    const supabase = recoveryClient;
    if (!supabase) {
      setNotice({
        type: "error",
        message: unavailableMessage,
      });
      return;
    }

    setIsSubmitting(true);

    try {
      if (isSetup) {
        const response = await fetch("/api/users/setup", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${setupAccessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ token: setupToken, password }),
          cache: "no-store",
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) {
          setNotice({
            type: "error",
            message: result.error || "We couldn't set your password. Request a new setup link and try again.",
          });
          return;
        }
      } else {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) {
          setNotice({
            type: "error",
            message:
              "We couldn't update your password. The reset link may have expired; request a new one and try again.",
          });
          return;
        }
      }

      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) {
        setNotice({
          type: "error",
          message: isSetup
            ? "Your password was set, but we couldn't end this session. Please sign out before continuing."
            : "Your password was changed, but we couldn't end this session. Please sign out before continuing.",
        });
        return;
      }

      if (typeof window !== "undefined") {
        window.location.assign("/login");
      }

      router.replace("/login");
      router.refresh();
    } catch {
      setNotice({
        type: "error",
        message: isSetup
          ? "We couldn't set your password. Check your connection and try again."
          : "We couldn't reach the sign-in service. Check your connection and try again.",
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  const isSetup = setupToken !== null;
  const passwordMinimumLength = isSetup ? setupMinimumPasswordLength : minimumPasswordLength;

  if (isCheckingLink) {
    return (
      <p className="mt-8 text-sm text-slate-600" role="status">
        {isInitialSetup ? "Checking your setup link..." : "Checking your reset link..."}
      </p>
    );
  }

  if (!linkIsValid) {
    return (
      <div className="mt-8 space-y-5">
        {notice && (
          <p
            aria-live="polite"
            className={`rounded-lg px-4 py-3 text-sm ${notice.type === "pending" ? "bg-amber-50 text-amber-800" : "bg-rose-50 text-rose-800"}`}
            role={notice.type === "pending" ? "status" : "alert"}
          >
            {notice.message}
          </p>
        )}
        {retrySetupLink ? (
          <button
            className="flex w-full justify-center rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-200"
            onClick={retrySetupLink}
            type="button"
          >
            Check setup link again
          </button>
        ) : <Link
          className="flex w-full justify-center rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-200"
          href={isInitialSetup ? "/login" : "/forgot-password"}
        >
          {isInitialSetup ? "Back to sign in" : "Request a new reset link"}
        </Link>}
      </div>
    );
  }

  return (
    <form className="mt-8 space-y-5" onSubmit={handleSubmit}>
      <div>
        <label
          className="block text-sm font-medium text-slate-700"
          htmlFor="reset-password"
        >
          New password
        </label>
        <input
          autoComplete="new-password"
          className="mt-2 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-950 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
          id="reset-password"
          minLength={passwordMinimumLength}
          maxLength={isSetup ? maximumSetupPasswordLength : undefined}
          name="password"
          aria-describedby="reset-password-hint"
          required
          type={showPassword ? "text" : "password"}
        />
        <p className="password-hint" id="reset-password-hint">{isSetup ? `Use ${setupMinimumPasswordLength}–${maximumSetupPasswordLength} characters.` : `Use at least ${minimumPasswordLength} characters.`}</p>
      </div>

      <div>
        <label
          className="block text-sm font-medium text-slate-700"
          htmlFor="reset-password-confirmation"
        >
          Confirm new password
        </label>
        <input
          autoComplete="new-password"
          className="mt-2 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-950 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
          id="reset-password-confirmation"
          minLength={passwordMinimumLength}
          maxLength={isSetup ? maximumSetupPasswordLength : undefined}
          name="confirm-password"
          required
          type={showPassword ? "text" : "password"}
        />
      </div>

      <button type="button" className="password-toggle" aria-controls="reset-password reset-password-confirmation" aria-pressed={showPassword} onClick={() => setShowPassword((value) => !value)}>{showPassword ? "Hide passwords" : "Show passwords"}</button>

      {notice && (
        <p
          aria-live="polite"
          className="rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-800"
          role="alert"
        >
          {notice.message}
        </p>
      )}

      <button
        className="flex w-full justify-center rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-200 disabled:cursor-not-allowed disabled:opacity-60"
        disabled={isSubmitting}
        type="submit"
      >
        {isSubmitting ? (isInitialSetup ? "Setting password..." : "Updating password...") : (isInitialSetup ? "Set password" : "Reset password")}
      </button>
    </form>
  );
}
