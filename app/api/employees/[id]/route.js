import { authorizeEmployeeRight } from "../../../lib/employee-access";
import { validateEmployeeInput } from "../../../lib/employee-validation.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(request, { params }) {
  const authorization = await authorizeEmployeeRight(request, "edit");
  if (authorization.response) return authorization.response;

  const { id } = await params;
  if (!id) {
    return Response.json({ error: "Choose a valid employee to update." }, { status: 400 });
  }

  let input;
  try {
    input = await request.json();
  } catch {
    return Response.json({ error: "Submit valid employee details." }, { status: 400 });
  }

  const validation = validateEmployeeInput(input, { editing: true });
  if (validation.errors) {
    return Response.json(
      { error: "Check the highlighted employee fields.", errors: validation.errors },
      { status: 422 },
    );
  }

  try {
    const { data, error } = await authorization.supabase
      .from("users")
      .update(validation.value)
      .eq("id", id)
      .select("id, name, email, role, created_at")
      .maybeSingle();

    if (error?.code === "23505") {
      return Response.json(
        {
          error: "An employee with this email already exists.",
          errors: { email: "This email is already in use." },
        },
        { status: 409 },
      );
    }
    if (error) {
      console.error("Could not update employee.", error);
      return Response.json({ error: "Employee could not be updated." }, { status: 500 });
    }
    if (!data) {
      return Response.json(
        { error: "Employee was not found or is not available." },
        { status: 404 },
      );
    }

    return Response.json({ employee: data });
  } catch (error) {
    console.error("Could not reach Supabase while updating an employee.", error);
    return Response.json(
      { error: "Employee could not be updated. Check your connection and try again." },
      { status: 502 },
    );
  }
}
