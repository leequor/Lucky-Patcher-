import { authorizeSalesRight } from "../../../lib/sales-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const authorization = await authorizeSalesRight(request, "view");
  if (authorization.response) return authorization.response;

  try {
    const [customerResult, employeeResult] = await Promise.all([
      authorization.supabase
        .from("customer_active")
        .select("custno,custname")
        .order("custname", { ascending: true }),
      authorization.supabase
        .from("employee_active")
        .select("id,name,email")
        .order("name", { ascending: true }),
    ]);

    if (customerResult.error) {
      console.error("Could not load sales customer options.", customerResult.error);
      return Response.json(
        { error: "Customer options could not be loaded." },
        { status: 500 },
      );
    }
    if (employeeResult.error) {
      console.error("Could not load sales salesperson options.", employeeResult.error);
      return Response.json(
        { error: "Salesperson options could not be loaded." },
        { status: 500 },
      );
    }

    return Response.json({
      customers: (customerResult.data || []).map((customer) => ({
        code: customer.custno,
        name: customer.custname,
      })),
      salespersons: (employeeResult.data || []).map((employee) => ({
        id: employee.id,
        name: employee.name || employee.email,
      })),
    });
  } catch (error) {
    console.error("Could not reach Supabase while loading sales options.", error);
    return Response.json(
      { error: "Sales options could not be loaded. Check your connection and try again." },
      { status: 502 },
    );
  }
}
