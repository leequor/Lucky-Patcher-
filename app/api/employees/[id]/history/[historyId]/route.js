import { authorizeEmployeeRight } from "../../../../../lib/employee-access";
import { validateEmployeeJobHistoryInput } from "../../../../../lib/employee-job-history-validation.mjs";
import { employeeJobHistoryMutationResponse, employeeMutationError } from "../../../../../lib/employee-job-history-response.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(request, { params }) {
  const authorization = await authorizeEmployeeRight(request, "historyEdit");
  if (authorization.response) return authorization.response;
  const { id, historyId } = await params;
  if (!id || !historyId) return Response.json({ error: "Choose a valid job history row." }, { status: 400 });
  let input;
  try { input = await request.json(); }
  catch { return Response.json({ error: "Submit valid job history details." }, { status: 400 }); }
  // The RPC locks the existing row and verifies that legacy is its original action.
  const validation = validateEmployeeJobHistoryInput(input, {}, { allowLegacy: true });
  if (validation.errors) return Response.json({ error: "Check the highlighted job history fields.", errors: validation.errors }, { status: 422 });
  try {
    const { data, error } = await authorization.supabase.rpc("save_employee_history", {
      p_employee_id: id, p_history_id: historyId, p_details: validation.value,
    });
    if (error) return employeeMutationError(error, "Job history could not be updated.");
    if (!data?.success) return Response.json({ error: "Job history update could not be verified." }, { status: 502 });
    return employeeJobHistoryMutationResponse();
  } catch {
    return Response.json({ error: "Job history could not be updated. Check your connection and try again." }, { status: 502 });
  }
}

export async function DELETE(request, { params }) {
  const authorization = await authorizeEmployeeRight(request, "historyDelete");
  if (authorization.response) return authorization.response;
  const { id, historyId } = await params;
  if (!id || !historyId) return Response.json({ error: "Choose a valid job history row." }, { status: 400 });
  try {
    const { data, error } = await authorization.supabase.rpc("delete_employee_history", {
      p_employee_id: id, p_history_id: historyId,
    });
    if (error) return employeeMutationError(error, "Job history could not be deleted.");
    if (!data?.success) return Response.json({ error: "Job history deletion could not be verified." }, { status: 502 });
    return employeeJobHistoryMutationResponse();
  } catch {
    return Response.json({ error: "Job history could not be deleted. Check your connection and try again." }, { status: 502 });
  }
}
