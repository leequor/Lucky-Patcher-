import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { validateRegistrationInput } from "../../lib/user-validation.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request) {
  const headers = { "Cache-Control": "no-store" };
  let input;
  try { input = await request.json(); } catch { return Response.json({ error: "Submit valid registration details." }, { status: 400, headers }); }
  const parsed = validateRegistrationInput(input);
  if (parsed.error) return Response.json({ error: parsed.error }, { status: 422, headers });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return Response.json({ error: "Registration is temporarily unavailable." }, { status: 503, headers });
  try {
    const signup = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    // Auth requires a password for signUp. The random credential never leaves this
    // server; every new profile remains pending and password_setup_required.
    const hiddenCredential = randomBytes(36).toString("base64url");
    const { error } = await signup.auth.signUp({
      email: parsed.value.email,
      password: hiddenCredential,
      options: { data: { name: parsed.value.name, first_name: parsed.value.firstName, last_name: parsed.value.lastName } },
    });
    if (error) {
      if (error.code === "email_address_not_authorized") return Response.json({ error: "Registration email delivery is restricted. Ask the system operator to configure a custom SMTP sender in Supabase Auth before trying again." }, { status: 503, headers });
      if (error.status === 429 || ["over_email_send_rate_limit", "over_request_rate_limit"].includes(error.code)) return Response.json({ error: "The registration email limit was reached. Wait before trying again, or ask the system operator to configure a custom SMTP sender in Supabase Auth." }, { status: 429, headers });
      const duplicate = ["email_exists", "user_already_exists"].includes(error.code) || /already (registered|exists)/i.test(error.message || "");
      if (!duplicate) return Response.json({ error: "Registration could not be completed. Try again later." }, { status: 502, headers });
    }
    // Same response prevents an email-existence oracle. Auth owns confirmation and throttling.
    return Response.json({ message: "Registration request accepted. If the address can be registered, check your inbox and spam for verification instructions; email delivery is not confirmed. A superadmin must approve the account before one-time password setup and ERP access." }, { status: 202, headers });
  } catch {
    return Response.json({ error: "Registration could not be confirmed. Check your email before submitting again. If no instructions arrive, ask the system operator to check Auth email delivery." }, { status: 502, headers });
  }
}
