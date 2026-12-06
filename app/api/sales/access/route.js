import { getSalesRights } from "../../../lib/sales-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const access = await getSalesRights(request);
  if (access.response) return access.response;

  return Response.json({
    canViewSales: access.rights.view,
    canAddSales: access.rights.add,
    canDeleteSales: access.rights.delete,
    canRestoreSales: access.rights.restore,
  });
}
