import { authorizeEmployeeRight } from "../../../../lib/employee-access";
import { employeeMutationError } from "../../../../lib/employee-job-history-response.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request, { params }) {
  const authorization = await authorizeEmployeeRight(request, "restore");
  if (authorization.response) return authorization.response;
  const { id } = await params;
  if (!id) return Response.json({ error: "Choose a valid employee." }, { status: 400 });
  try {
    const { data, error } = await authorization.supabase.rpc("restore_employee_master", { p_employee_id: id });
    if (error) return employeeMutationError(error);
    if (!data?.success) return Response.json({ error: "Employee was not found." }, { status: 404 });
    return Response.json({ success: true });
  } catch {
    return Response.json({ error: "Employee could not be restored. Check your connection and try again." }, { status: 502 });
  }
}
