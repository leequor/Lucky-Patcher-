import { authorizeAuditAccess } from "../../lib/audit-access";
import { parseAuditParams } from "../../lib/audit-query.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const parsed = parseAuditParams(new URL(request.url).searchParams);
  if (parsed.error) return Response.json({ error: parsed.error }, { status: 400 });
  const authorization = await authorizeAuditAccess(request);
  if (authorization.response) return authorization.response;
  const { entityType, action, search, page, pageSize } = parsed.filters;
  const firstRow = (page - 1) * pageSize;

  try {
    let query = authorization.supabase
      .from("audit_log")
      .select("id,entity_type,entity_id,action,actor_id,details,created_at,actor:users(name,email)", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(firstRow, firstRow + pageSize - 1);
    if (entityType) query = query.ilike("entity_type", `%${entityType}%`);
    if (action) query = query.eq("action", action);
    if (search) {
      const safeSearch = search
        .replaceAll("\\", "\\\\")
        .replaceAll("*", "\\*")
        .replaceAll("%", "\\%");
      query = query.or(`entity_id.ilike.*${safeSearch}*,entity_type.ilike.*${safeSearch}*`);
    }

    const { data, error, count } = await query;
    if (error) {
      console.error("Could not load audit log.", error);
      return Response.json({ error: "Audit log could not be loaded." }, { status: 500 });
    }
    return Response.json({
      entries: (data || []).map((row) => ({
        id: row.id,
        entityType: row.entity_type,
        entityId: row.entity_id,
        action: row.action,
        actorId: row.actor_id,
        actorName: row.actor?.name || row.actor?.email || null,
        details: row.details,
        createdAt: row.created_at,
      })),
      total: count || 0,
      page,
      pageSize,
    });
  } catch (error) {
    console.error("Could not reach Supabase while loading audit log.", error);
    return Response.json({ error: "Audit log could not be loaded. Check your connection and try again." }, { status: 502 });
  }
}
