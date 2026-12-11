import { authorizeEmployeeRight, getEmployeeRights } from "../../../../lib/employee-access";
import { validateEmployeeJobHistoryInput } from "../../../../lib/employee-job-history-validation.mjs";
import { employeeJobHistoryMutationResponse, employeeMutationError } from "../../../../lib/employee-job-history-response.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request, { params }) {
  if (new URL(request.url).searchParams.get("options") === "1") {
    const access = await getEmployeeRights(request);
    if (access.response) return access.response;
    if (!access.rights.historyAdd && !access.rights.historyEdit) return Response.json({ error: "History add or edit right required." }, { status: 403 });
    try {
      const { data, error } = await access.supabase.rpc("erp_hr_history_options");
      if (error) return employeeMutationError(error, "History options could not be loaded.");
      if (!Array.isArray(data?.jobs) || !Array.isArray(data?.departments)) return Response.json({ error: "History options could not be verified." }, { status: 502 });
      return Response.json({
        jobs: data.jobs.map(({ id, code, title }) => ({ id, code, title })),
        departments: data.departments.map(({ id, code, name }) => ({ id, code, name })),
      });
    } catch {
      return Response.json({ error: "History options could not be loaded." }, { status: 502 });
    }
  }
  const authorization = await authorizeEmployeeRight(request, "historyView");
  if (authorization.response) return authorization.response;
  const { id } = await params;
  if (!id) return Response.json({ error: "Choose a valid employee." }, { status: 400 });
  try {
    const { data, error } = await authorization.supabase.rpc("erp_list_employee_history", {
      p_employee_id: id, p_status: new URL(request.url).searchParams.get("status") || "active",
    });
    if (error) return employeeMutationError(error, "Job history could not be loaded.");
    if (!Array.isArray(data?.history)) return Response.json({ error: "History list could not be verified." }, { status: 502 });
    return Response.json(data);
  } catch {
    return Response.json({ error: "Job history could not be loaded. Check your connection and try again." }, { status: 502 });
  }
}

export async function POST(request, { params }) {
  const authorization = await authorizeEmployeeRight(request, "historyAdd");
  if (authorization.response) return authorization.response;
  const { id } = await params;
  if (!id) return Response.json({ error: "Choose a valid employee." }, { status: 400 });
  let input;
  try { input = await request.json(); }
  catch { return Response.json({ error: "Submit valid job history details." }, { status: 400 }); }
  const validation = validateEmployeeJobHistoryInput(input);
  if (validation.errors) return Response.json({ error: "Check the highlighted job history fields.", errors: validation.errors }, { status: 422 });
  try {
    const { data, error } = await authorization.supabase.rpc("save_employee_history", {
      p_employee_id: id, p_history_id: null, p_details: validation.value,
    });
    if (error) return employeeMutationError(error, "Job history could not be added.");
    if (!data?.success) return Response.json({ error: "Job history could not be verified." }, { status: 502 });
    return employeeJobHistoryMutationResponse(201);
  } catch {
    return Response.json({ error: "Job history could not be added. Check your connection and try again." }, { status: 502 });
  }
}
