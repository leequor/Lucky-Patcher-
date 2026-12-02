import { authorizeEmployeeRight } from "../../../../lib/employee-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request, { params }) {
  const authorization = await authorizeEmployeeRight(request, "restore");
  if (authorization.response) return authorization.response;

  const { id } = await params;
  if (!id) {
    return Response.json({ error: "Choose a valid employee to restore." }, { status: 400 });
  }

  try {
    const { data, error } = await authorization.supabase.rpc("restore_employee", {
      p_employee_id: id,
    });
    if (error) {
      if (error.code === "42501") {
        return Response.json(
          { error: "You are not allowed to restore this employee." },
          { status: 403 },
        );
      }
      console.error("Could not restore employee.", error);
      return Response.json(
        { error: "Employee could not be restored." },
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
    console.error("Could not reach Supabase while restoring an employee.", error);
    return Response.json(
      { error: "Employee could not be restored. Check your connection and try again." },
      { status: 502 },
    );
  }
}
