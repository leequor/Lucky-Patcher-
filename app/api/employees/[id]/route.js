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
      .select("id, name, email, role, created_at, service_date, separation_date, is_deleted")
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

export async function DELETE(request, { params }) {
  const authorization = await authorizeEmployeeRight(request, "delete");
  if (authorization.response) return authorization.response;

  const { id } = await params;
  if (!id) {
    return Response.json({ error: "Choose a valid employee to delete." }, { status: 400 });
  }

  try {
    const { data, error } = await authorization.supabase.rpc("soft_delete_employee", {
      p_employee_id: id,
    });
    if (error) {
      if (error.code === "42501") {
        return Response.json(
          { error: "You are not allowed to delete this employee." },
          { status: 403 },
        );
      }
      console.error("Could not soft delete employee.", error);
      return Response.json(
        { error: "Employee could not be deleted." },
        { status: 500 },
      );
    }
    if (!data?.success) {
      return Response.json(
        { error: "Employee was not found or is not available." },
        { status: 404 },
      );
    }
    return Response.json({ employee: data.employee });
  } catch (error) {
    console.error("Could not reach Supabase while deleting an employee.", error);
    return Response.json(
      { error: "Employee could not be deleted. Check your connection and try again." },
      { status: 502 },
    );
  }
}
