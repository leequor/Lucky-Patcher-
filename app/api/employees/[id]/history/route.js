import { authorizeEmployeeRight } from "../../../../lib/employee-access";
import { validateEmployeeJobHistoryInput } from "../../../../lib/employee-job-history-validation.mjs";
import { employeeJobHistoryMutationResponse } from "../../../../lib/employee-job-history-response.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function mapRow(row) {
  return {
    id: row.id,
    effectiveDate: row.effective_date,
    jobCode: row.jobcode,
    jobTitle: row.job?.jobtitle || null,
    departmentCode: row.deptcode,
    departmentName: row.department?.deptname || null,
    action: row.action,
    salary: row.salary,
  };
}

export async function GET(request, { params }) {
  const authorization = await authorizeEmployeeRight(request, "historyView");
  if (authorization.response) return authorization.response;

  const { id } = await params;
  if (!id) {
    return Response.json({ error: "Choose a valid employee." }, { status: 400 });
  }

  try {
    const { data, error } = await authorization.supabase
      .from("employee_job_history")
      .select("id, effective_date, jobcode, deptcode, action, salary, is_deleted, job:job(jobtitle), department:department(deptname)")
      .eq("employee_id", id)
      .eq("is_deleted", false)
      .order("effective_date", { ascending: false });

    if (error) {
      console.error("Could not load employee job history.", error);
      return Response.json(
        { error: "Job history could not be loaded. Please try again." },
        { status: 500 },
      );
    }

    return Response.json({ history: (data || []).map(mapRow) });
  } catch (error) {
    console.error("Could not reach Supabase while loading employee job history.", error);
    return Response.json(
      { error: "Job history could not be loaded. Check your connection and try again." },
      { status: 502 },
    );
  }
}

export async function POST(request, { params }) {
  const authorization = await authorizeEmployeeRight(request, "historyAdd");
  if (authorization.response) return authorization.response;

  const { id } = await params;
  if (!id) {
    return Response.json({ error: "Choose a valid employee." }, { status: 400 });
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
    const { count, error } = await authorization.supabase
      .from("employee_job_history")
      .insert({
        employee_id: id,
        effective_date: validation.value.effectiveDate,
        jobcode: validation.value.jobCode,
        deptcode: validation.value.departmentCode,
        action: validation.value.action,
        salary: validation.value.salary,
        is_deleted: false,
      }, { count: "exact" });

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
      console.error("Could not add employee job history.", error);
      return Response.json({ error: "Job history could not be added." }, { status: 500 });
    }
    if (count !== 1) {
      console.error("Employee job history insert returned an unexpected row count.", count);
      return Response.json({ error: "Job history could not be verified." }, { status: 502 });
    }

    return employeeJobHistoryMutationResponse(201);
  } catch (error) {
    console.error("Could not reach Supabase while adding employee job history.", error);
    return Response.json(
      { error: "Job history could not be added. Check your connection and try again." },
      { status: 502 },
    );
  }
}
