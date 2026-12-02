import { getEmployeeRights } from "../../../lib/employee-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const access = await getEmployeeRights(request);
  if (access.response) return access.response;

  return Response.json({
    canViewEmployees: access.rights.view,
    canAddEmployees: access.rights.add,
    canEditEmployees: access.rights.edit,
    canDeleteEmployees: access.rights.delete,
    canRestoreEmployees: access.rights.restore,
  });
}
