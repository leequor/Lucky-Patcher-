import { authorizeEmployeeRight } from "../../lib/employee-access";
import { parseEmployeeListParams } from "../../lib/employee-query.mjs";
import { validateEmployeeInput } from "../../lib/employee-validation.mjs";
import { employeeMutationError } from "../../lib/employee-job-history-response.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const authorization = await authorizeEmployeeRight(request, "view");
  if (authorization.response) return authorization.response;
  const parsed = parseEmployeeListParams(new URL(request.url).searchParams);
  if (parsed.error) return Response.json({ error: parsed.error }, { status: 400 });
  const { search, status, page, pageSize } = parsed.filters;
  if (!Number.isSafeInteger(page * pageSize)) {
    return Response.json({ error: "The requested page is outside the supported range." }, { status: 400 });
  }
  try {
    const { data, error } = await authorization.supabase.rpc("erp_list_employees", {
      p_search: search, p_status: status, p_page: page, p_page_size: pageSize,
    });
    if (error) return employeeMutationError(error, "Employees could not be loaded.");
    if (!Array.isArray(data?.employees) || !Number.isSafeInteger(data?.total) || data.total < 0) {
      return Response.json({ error: "Employee list could not be verified." }, { status: 502 });
    }
    return Response.json({ ...data, page, pageSize });
  } catch {
    return Response.json({ error: "Employees could not be loaded. Check your connection and try again." }, { status: 502 });
  }
}

export async function POST(request) {
  const authorization = await authorizeEmployeeRight(request, "add");
  if (authorization.response) return authorization.response;
  let input;
  try { input = await request.json(); }
  catch { return Response.json({ error: "Submit valid employee details." }, { status: 400 }); }
  const validation = validateEmployeeInput(input);
  if (validation.errors) {
    return Response.json({ error: "Check the highlighted employee fields.", errors: validation.errors }, { status: 422 });
  }
  try {
    const { data, error } = await authorization.supabase.rpc("save_employee_profile", {
      p_employee_id: null, p_details: validation.value,
    });
    if (error) return employeeMutationError(error);
    if (!data?.success) return Response.json({ error: "Employment could not be verified." }, { status: 502 });
    return Response.json({ success: true }, { status: 201 });
  } catch {
    return Response.json({ error: "Employee could not be saved. Check your connection and try again." }, { status: 502 });
  }
}
