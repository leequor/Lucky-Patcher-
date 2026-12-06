import { authorizeAuditAccess } from "../../../lib/audit-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const authorization = await authorizeAuditAccess(request);
  if (authorization.response) return authorization.response;
  return Response.json({ canViewAudit: true });
}
