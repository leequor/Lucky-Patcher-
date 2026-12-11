import { authorizeEmployeeRight } from "../../../lib/employee-access";
import { validateEmployeeInput } from "../../../lib/employee-validation.mjs";
import { employeeMutationError } from "../../../lib/employee-job-history-response.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const validId = (id) => /^[A-Za-z0-9_-]{1,40}$/.test(id || "");

export async function PATCH(request, { params }) {
  const authorization = await authorizeEmployeeRight(request, "edit");
  if (authorization.response) return authorization.response;
  const { id } = await params;
  if (!validId(id)) return Response.json({ error: "Choose a valid employee." }, { status: 400 });
  let input;
  try { input = await request.json(); }
  catch { return Response.json({ error: "Submit valid employee details." }, { status: 400 }); }
  const validation = validateEmployeeInput(input, { editing: true });
  if (validation.errors) {
    return Response.json({ error: "Check the highlighted employee fields.", errors: validation.errors }, { status: 422 });
  }
  try {
    const { data, error } = await authorization.supabase.rpc("save_employee_profile", {
      p_employee_id: id, p_details: validation.value,
    });
    if (error) return employeeMutationError(error);
    if (!data?.success) return Response.json({ error: "Employment could not be verified." }, { status: 502 });
    return Response.json({ success: true });
  } catch {
    return Response.json({ error: "Employee could not be saved. Check your connection and try again." }, { status: 502 });
  }
}

export async function DELETE(request, { params }) {
  const authorization = await authorizeEmployeeRight(request, "delete");
  if (authorization.response) return authorization.response;
  const { id } = await params;
  if (!validId(id)) return Response.json({ error: "Choose a valid employee." }, { status: 400 });
  try {
    const { data, error } = await authorization.supabase.rpc("soft_delete_employee_master", { p_employee_id: id });
    if (error) return employeeMutationError(error);
    if (!data?.success) return Response.json({ error: "Employee was not found." }, { status: 404 });
    return Response.json({ success: true });
  } catch {
    return Response.json({ error: "Employee could not be deleted. Check your connection and try again." }, { status: 502 });
  }
}
