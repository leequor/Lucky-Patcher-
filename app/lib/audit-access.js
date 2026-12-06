export async function authorizeAuditAccess(request) {
  const authorization = request.headers.get("authorization") || "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) return { response: Response.json({ error: "Sign in to continue." }, { status: 401 }) };

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    return { response: Response.json({ error: "Audit access is not configured." }, { status: 503 }) };
  }

  const { createClient } = await import("@supabase/supabase-js");
  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${tokenMatch[1]}` } },
  });
  const { data: { user }, error: authError } = await supabase.auth.getUser(tokenMatch[1]);
  if (authError || !user) return { response: Response.json({ error: "Sign in again." }, { status: 401 }) };
  const { data: profile, error } = await supabase
    .from("users")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  if (error) return { response: Response.json({ error: "Audit access could not be checked." }, { status: 500 }) };
  if (profile?.role !== "superadmin") {
    return { response: Response.json({ error: "Only superadmin users can view the audit log." }, { status: 403 }) };
  }
  return { supabase };
}
