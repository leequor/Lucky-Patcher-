import { authorizeEmployeeRight } from "../../lib/employee-access";
import {
  escapeEmployeeSearch,
  parseEmployeeListParams,
} from "../../lib/employee-query.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const parsed = parseEmployeeListParams(new URL(request.url).searchParams);
  if (parsed.error) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  const authorization = await authorizeEmployeeRight(request, "view");
  if (authorization.response) return authorization.response;

  const { search, role, page, pageSize } = parsed.filters;
  const firstRow = (page - 1) * pageSize;
  if (!Number.isSafeInteger(firstRow) || !Number.isSafeInteger(firstRow + pageSize - 1)) {
    return Response.json(
      { error: "The requested page is outside the supported range." },
      { status: 400 },
    );
  }

  let query = authorization.supabase
    .from("users")
    .select("id, name, email, role, created_at", { count: "exact" })
    .order("name", { ascending: true, nullsFirst: false })
    .range(firstRow, firstRow + pageSize - 1);

  if (role !== "all") query = query.eq("role", role);

  const safeSearch = escapeEmployeeSearch(search);
  if (safeSearch) {
    const pattern = `*${safeSearch}*`;
    query = query.or(
      `name.ilike.${pattern},email.ilike.${pattern},role.ilike.${pattern},id.ilike.${pattern}`,
    );
  }

  try {
    const { data, error, count } = await query;
    if (error) {
      console.error("Could not load employee records.", error);
      return Response.json(
        { error: "Employees could not be loaded. Please try again." },
        { status: 500 },
      );
    }

    return Response.json({
      employees: data || [],
      total: count || 0,
      page,
      pageSize,
    });
  } catch (error) {
    console.error("Could not reach Supabase while loading employees.", error);
    return Response.json(
      { error: "Employees could not be loaded. Check your connection and try again." },
      { status: 502 },
    );
  }
}
