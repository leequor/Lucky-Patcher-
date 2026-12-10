import { authorizeDepartmentRight } from "../../lib/department-access";
import { parseDepartmentListParams } from "../../lib/department-query.mjs";
import { validateDepartmentInput } from "../../lib/department-validation.mjs";
import { employeeMutationError } from "../../lib/employee-job-history-response.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const parsed = parseDepartmentListParams(new URL(request.url).searchParams);
  if (parsed.error) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  const { search, status, page, pageSize } = parsed.filters;
  const authorization = await authorizeDepartmentRight(request, "view");
  if (authorization.response) return authorization.response;

  const firstRow = (page - 1) * pageSize;
  if (
    !Number.isSafeInteger(firstRow) ||
    !Number.isSafeInteger(firstRow + pageSize - 1)
  ) {
    return Response.json(
      { error: "The requested page is outside the supported range." },
      { status: 400 },
    );
  }

  try {
    const { data, error } = await authorization.supabase.rpc("erp_list_hr_lookups", {
      p_kind: "departments", p_search: search, p_status: status, p_page: page, p_page_size: pageSize,
    });
    if (error) return employeeMutationError(error, "Departments could not be loaded.");
    if (!Array.isArray(data?.departments) || !Number.isSafeInteger(data?.total) || data.total < 0) return Response.json({ error: "Department list could not be verified." }, { status: 502 });
    return Response.json({ ...data, page, pageSize });
  } catch (error) {
    console.error("Could not reach Supabase while loading departments.", error);
    return Response.json(
      { error: "Departments could not be loaded. Check your connection and try again." },
      { status: 502 },
    );
  }
}

export async function POST(request) {
  const authorization = await authorizeDepartmentRight(request, "add");
  if (authorization.response) return authorization.response;

  let input;
  try {
    input = await request.json();
  } catch {
    return Response.json({ error: "Submit valid department details." }, { status: 400 });
  }

  const validation = validateDepartmentInput(input);
  if (validation.errors) {
    return Response.json(
      { error: "Check the highlighted department fields.", errors: validation.errors },
      { status: 422 },
    );
  }

  try {
    const { data, error } = await authorization.supabase.rpc("save_hr_department", {
      p_id: null, p_details: validation.value,
    });

    if (error?.code === "23505") {
      return Response.json(
        {
          error: "A department with this code already exists.",
          errors: { code: "This code is already in use." },
        },
        { status: 409 },
      );
    }
    if (error) {
      if (["42501", "23514"].includes(error.code)) return employeeMutationError(error);
      console.error("Could not create department.", error);
      return Response.json(
        { error: "Department could not be created." },
        { status: 500 },
      );
    }

    if (!data?.success) return Response.json({ error: "Department could not be verified." }, { status: 502 });
    return Response.json({ success: true }, { status: 201 });
  } catch (error) {
    console.error("Could not reach Supabase while creating a department.", error);
    return Response.json(
      { error: "Department could not be created. Check your connection and try again." },
      { status: 502 },
    );
  }
}
