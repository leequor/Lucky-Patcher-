import { authorizeEmployeeRight } from "../../../../../lib/employee-access";
import { validateEmployeeJobHistoryInput } from "../../../../../lib/employee-job-history-validation.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function mapRow(row) {
  return {
    id: row.id,
    effectiveDate: row.effective_date,
    jobCode: row.jobcode,
    departmentCode: row.deptcode,
    action: row.action,
    salary: row.salary,
  };
}

export async function PATCH(request, { params }) {
  const authorization = await authorizeEmployeeRight(request, "historyEdit");
  if (authorization.response) return authorization.response;

  const { id, historyId } = await params;
  if (!id || !historyId) {
    return Response.json({ error: "Choose a valid job history row." }, { status: 400 });
  }

  let input;
  try {
    input = await request.json();
  } catch {
    return Response.json({ error: "Submit valid job history details." }, { status: 400 });
  }

  const validation = validateEmployeeJobHistoryInput(input);
  if (validation.errors) {
    return Response.json(
      { error: "Check the highlighted job history fields.", errors: validation.errors },
      { status: 422 },
    );
  }

  try {
    const { data, error } = await authorization.supabase
      .from("employee_job_history")
      .update({
        effective_date: validation.value.effectiveDate,
        jobcode: validation.value.jobCode,
        deptcode: validation.value.departmentCode,
        action: validation.value.action,
        salary: validation.value.salary,
      })
      .eq("id", historyId)
      .eq("employee_id", id)
      .eq("is_deleted", false)
      .select("id, effective_date, jobcode, deptcode, action, salary")
      .maybeSingle();

    if (error?.code === "23505") {
      return Response.json(
        {
          error: "A job history row already exists for this employee and effective date.",
          errors: { effectiveDate: "Choose a different effective date." },
        },
        { status: 409 },
      );
    }
    if (error) {
      console.error("Could not update employee job history.", error);
      return Response.json({ error: "Job history could not be updated." }, { status: 500 });
    }
    if (!data) {
      return Response.json({ error: "Job history row was not found." }, { status: 404 });
    }

    return Response.json({ history: mapRow(data) });
  } catch (error) {
    console.error("Could not reach Supabase while updating employee job history.", error);
    return Response.json(
      { error: "Job history could not be updated. Check your connection and try again." },
      { status: 502 },
    );
  }
}

export async function DELETE(request, { params }) {
  const authorization = await authorizeEmployeeRight(request, "historyDelete");
  if (authorization.response) return authorization.response;

  const { id, historyId } = await params;
  if (!id || !historyId) {
    return Response.json({ error: "Choose a valid job history row." }, { status: 400 });
  }

  try {
    const { data, error } = await authorization.supabase
      .from("employee_job_history")
      .update({ is_deleted: true })
      .eq("id", historyId)
      .eq("employee_id", id)
      .eq("is_deleted", false)
      .select("id, effective_date, jobcode, deptcode, action, salary")
      .maybeSingle();

    if (error) {
      console.error("Could not delete employee job history.", error);
      return Response.json({ error: "Job history could not be deleted." }, { status: 500 });
    }
    if (!data) {
      return Response.json({ error: "Job history row was not found." }, { status: 404 });
    }

    return Response.json({ history: mapRow(data) });
  } catch (error) {
    console.error("Could not reach Supabase while deleting employee job history.", error);
    return Response.json(
      { error: "Job history could not be deleted. Check your connection and try again." },
      { status: 502 },
    );
  }
}
