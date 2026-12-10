import { getProductRights } from "../../../lib/product-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const access = await getProductRights(request);
  if (access.response) {
    return access.response;
  }

  return Response.json({
    canViewProducts: access.rights.view,
    canAddProducts: access.rights.add,
    canEditProducts: access.rights.edit,
    canDeleteProducts: access.rights.delete,
    canRestoreProducts: access.canSeeDeleted && access.rights.restore,
    canSeeDeleted: access.canSeeDeleted,
    canRestoreProductPrices: access.canSeeDeleted && access.rights.priceEdit,
    canViewProductPrices: access.rights.priceView,
    canAddProductPrices: access.rights.priceAdd,
    canEditProductPrices: access.rights.priceEdit,
    canDeleteProductPrices: access.rights.priceDelete,
  });
}
