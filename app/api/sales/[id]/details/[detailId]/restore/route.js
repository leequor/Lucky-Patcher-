import { authorizeSalesRight } from "../../../../../../lib/sales-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request, { params }) {
  const authorization = await authorizeSalesRight(request, "restore");
  if (authorization.response) return authorization.response;
  const { id, detailId } = await params;
  if (!id || !detailId) return Response.json({ error: "Choose a valid sale line item." }, { status: 400 });

  try {
    const { count, error } = await authorization.supabase
      .from("sale_detail")
      .update({ is_deleted: false }, { count: "exact" })
      .eq("id", detailId)
      .eq("saleno", id)
      .eq("is_deleted", true);
    if (error) {
      console.error("Could not restore sale detail.", error);
      return Response.json({ error: "Line item could not be restored." }, { status: 500 });
    }
    if (count !== 1) return Response.json({ error: "Deleted line item was not found." }, { status: 404 });
    return Response.json({ success: true });
  } catch (error) {
    console.error("Could not reach Supabase while restoring sale detail.", error);
    return Response.json({ error: "Line item could not be restored. Check your connection and try again." }, { status: 502 });
  }
}
