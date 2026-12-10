import { authorizeEmployeeRight } from "../../../../../../lib/employee-access";
import { employeeJobHistoryMutationResponse, employeeMutationError } from "../../../../../../lib/employee-job-history-response.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request, { params }) {
  const authorization = await authorizeEmployeeRight(request, "historyRestore");
  if (authorization.response) return authorization.response;
  const { id, historyId } = await params;
  if (!id || !historyId) return Response.json({ error: "Choose a valid history row." }, { status: 400 });
  try {
    const { data, error } = await authorization.supabase.rpc("restore_employee_history", { p_employee_id: id, p_history_id: historyId });
    if (error) return employeeMutationError(error, "History could not be restored.");
    if (!data?.success) return Response.json({ error: "History restoration could not be verified." }, { status: 502 });
    return employeeJobHistoryMutationResponse();
  } catch {
    return Response.json({ error: "History could not be restored. Check your connection and try again." }, { status: 502 });
  }
}
