import { authorizeEmployeeRight } from "../../lib/employee-access";
import { authorizeProductRight } from "../../lib/product-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const report = new URL(request.url).searchParams.get("report") || "";

  if (report === "products") {
    const authorization = await authorizeProductRight(request, "view");
    if (authorization.response) return authorization.response;
    try {
      const { data: products, error: productError } = await authorization.supabase
        .from("product_active")
        .select("prodcode,description,unit")
        .order("description", { ascending: true });
      if (productError) throw productError;

      const codes = (products || []).map((product) => product.prodcode);
      const prices = new Map();
      if (codes.length > 0) {
        const { data: priceRows, error: priceError } = await authorization.supabase
          .from("product_current_price")
          .select("prodcode,unitprice")
          .in("prodcode", codes);
        if (priceError) throw priceError;
        for (const price of priceRows || []) {
          prices.set(price.prodcode, price.unitprice);
        }
      }
      return Response.json({
        title: "Product Master List",
        rows: (products || []).map((product) => ({
          code: product.prodcode,
          description: product.description,
          unit: product.unit,
          unitPrice: prices.get(product.prodcode) ?? null,
        })),
      });
    } catch (error) {
      console.error("Could not generate product report.", error);
      return Response.json({ error: "Product report could not be generated." }, { status: 500 });
    }
  }

  if (report === "employees-active" || report === "employees-all") {
    const authorization = await authorizeEmployeeRight(request, "view");
    if (authorization.response) return authorization.response;
    try {
      let query = authorization.supabase
        .from(report === "employees-active" ? "employee_active" : "users")
        .select("id,name,email,role,created_at,service_date,separation_date,is_deleted")
        .order("name", { ascending: true, nullsFirst: false });
      if (report === "employees-active") query = query.eq("is_deleted", false);
      const { data, error } = await query;
      if (error) throw error;
      return Response.json({
        title: report === "employees-active" ? "Active Employees" : "All Employees",
        rows: data || [],
      });
    } catch (error) {
      console.error("Could not generate employee report.", error);
      return Response.json({ error: "Employee report could not be generated." }, { status: 500 });
    }
  }

  if (report === "employee-history") {
    const authorization = await authorizeEmployeeRight(request, "historyView");
    if (authorization.response) return authorization.response;
    try {
      const { data, error } = await authorization.supabase
        .from("employee_job_history")
        .select("id,employee_id,effective_date,jobcode,deptcode,action,salary,is_deleted,employee:users(name,email),job:job(jobtitle),department:department(deptname)")
        .eq("is_deleted", false)
        .order("effective_date", { ascending: false });
      if (error) throw error;
      return Response.json({
        title: "Employee Job History",
        rows: (data || []).map((row) => ({
          id: row.id,
          employeeId: row.employee_id,
          employeeName: row.employee?.name || row.employee?.email || row.employee_id,
          effectiveDate: row.effective_date,
          jobCode: row.jobcode,
          jobTitle: row.job?.jobtitle || null,
          departmentCode: row.deptcode,
          departmentName: row.department?.deptname || null,
          action: row.action,
          salary: row.salary,
        })),
      });
    } catch (error) {
      console.error("Could not generate employee job history report.", error);
      return Response.json({ error: "Employee job history report could not be generated." }, { status: 500 });
    }
  }

  return Response.json({ error: "Choose a valid report." }, { status: 400 });
}
