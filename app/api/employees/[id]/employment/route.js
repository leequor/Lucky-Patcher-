import { authorizeEmployeeRight } from "../../../../lib/employee-access";
import { validateEmployeeSeparation } from "../../../../lib/employee-validation.mjs";
import { employeeMutationError } from "../../../../lib/employee-job-history-response.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request, { params }) {
  const authorization = await authorizeEmployeeRight(request, "edit");
  if (authorization.response) return authorization.response;
  const { id } = await params;
  let input;
  try { input = await request.json(); }
  catch { return Response.json({ error: "Submit valid employment details." }, { status: 400 }); }
  if (!id || !["separate", "reinstate"].includes(input?.action)) {
    return Response.json({ error: "Choose separation or reinstatement." }, { status: 400 });
  }
  const validation = input.action === "separate" ? validateEmployeeSeparation(input) : { value: null };
  if (validation.errors) return Response.json({ error: "Enter a valid separation date.", errors: validation.errors }, { status: 422 });
  try {
    const { data, error } = await authorization.supabase.rpc("change_employee_employment", {
      p_employee_id: id, p_action: input.action, p_separation_date: validation.value,
    });
    if (error) return employeeMutationError(error);
    if (!data?.success) return Response.json({ error: "Employment change could not be verified." }, { status: 502 });
    return Response.json({ success: true });
  } catch {
    return Response.json({ error: "Employment could not be changed. Check your connection and try again." }, { status: 502 });
  }
}
