import { authorizeEmployeeRight } from "../../lib/employee-access";
import {
  escapeEmployeeSearch,
  parseEmployeeListParams,
} from "../../lib/employee-query.mjs";
import { validateEmployeeInput } from "../../lib/employee-validation.mjs";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const parsed = parseEmployeeListParams(new URL(request.url).searchParams);
  if (parsed.error) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  const { search, role, status, page, pageSize } = parsed.filters;
  const firstRow = (page - 1) * pageSize;
  if (!Number.isSafeInteger(firstRow) || !Number.isSafeInteger(firstRow + pageSize - 1)) {
    return Response.json(
      { error: "The requested page is outside the supported range." },
      { status: 400 },
    );
  }

  const authorizationRight = status === "deleted" ? "restore" : "view";
  const listedAuthorization = await authorizeEmployeeRight(request, authorizationRight);
  if (listedAuthorization.response) return listedAuthorization.response;

  let query = listedAuthorization.supabase
    .from(status === "active" ? "employee_active" : "users")
    .select("id, name, email, role, created_at, service_date, separation_date, is_deleted", { count: "exact" })
    .order("name", { ascending: true, nullsFirst: false })
    .range(firstRow, firstRow + pageSize - 1);

  if (role !== "all") query = query.eq("role", role);
  if (status === "deleted") query = query.eq("is_deleted", true);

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

export async function POST(request) {
  const authorization = await authorizeEmployeeRight(request, "add");
  if (authorization.response) return authorization.response;

  let input;
  try {
    input = await request.json();
  } catch {
    return Response.json({ error: "Submit valid employee details." }, { status: 400 });
  }

  const validation = validateEmployeeInput(input);
  if (validation.errors) {
    return Response.json(
      { error: "Check the highlighted employee fields.", errors: validation.errors },
      { status: 422 },
    );
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    return Response.json(
      { error: "Employee creation is not configured." },
      { status: 503 },
    );
  }

  try {
    const signupClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        autoRefreshToken: false,
        detectSessionInUrl: false,
        persistSession: false,
      },
    });
    const { data, error } = await signupClient.auth.signUp({
      email: validation.value.email,
      password: validation.value.password,
      options: {
        data: { name: validation.value.name },
      },
    });

    if (error) {
      const message = error.message?.toLowerCase() || "";
      if (
        error.code === "email_exists" ||
        error.code === "user_already_exists" ||
        message.includes("already registered") ||
        message.includes("already exists")
      ) {
        return Response.json(
          {
            error: "An employee with this email already exists.",
            errors: { email: "This email is already in use." },
          },
          { status: 409 },
        );
      }
      return Response.json(
        { error: error.message || "Employee could not be created." },
        { status: 400 },
      );
    }

    if (!data.user || data.user.identities?.length === 0) {
      return Response.json(
        {
          error: "An employee with this email already exists.",
          errors: { email: "This email is already in use." },
        },
        { status: 409 },
      );
    }

    const { data: profile, error: profileError } = await authorization.supabase
      .from("users")
      .update({
        name: validation.value.name,
        email: validation.value.email,
        role: validation.value.role,
        service_date: validation.value.service_date,
        separation_date: validation.value.separation_date,
      })
      .eq("id", data.user.id)
      .select("id, name, email, role, created_at, service_date, separation_date, is_deleted")
      .maybeSingle();

    if (profileError) {
      console.error("Could not finalize employee profile.", profileError);
      return Response.json(
        { error: "Employee account was created, but its profile could not be saved." },
        { status: 500 },
      );
    }
    if (!profile) {
      return Response.json(
        { error: "Employee account was created, but its profile was not found." },
        { status: 404 },
      );
    }

    return Response.json({ employee: profile }, { status: 201 });
  } catch (error) {
    console.error("Could not create employee.", error);
    return Response.json(
      { error: "Employee could not be created. Check your connection and try again." },
      { status: 502 },
    );
  }
}
