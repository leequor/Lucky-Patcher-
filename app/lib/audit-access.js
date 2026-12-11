import { getUserRights } from "./user-access";

export async function authorizeAuditAccess(request) {
  const access = await getUserRights(request, {}, "Audit");
  if (access.response) return access;
  if (access.profile?.role !== "superadmin") {
    return { response: Response.json({ error: "Only superadmin users can view the audit log." }, { status: 403 }) };
  }
  return { supabase: access.supabase };
}
