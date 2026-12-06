import { authorizeSalesRight } from "../../../lib/sales-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(request, { params }) {
  const authorization = await authorizeSalesRight(request, "delete");
  if (authorization.response) return authorization.response;
  const { id } = await params;
  if (!id) return Response.json({ error: "Choose a valid sale." }, { status: 400 });

  try {
    const { count, error } = await authorization.supabase
      .from("sale")
      .update({ is_deleted: true }, { count: "exact" })
      .eq("saleno", id)
      .eq("is_deleted", false);
    if (error) {
      console.error("Could not delete sale.", error);
      return Response.json({ error: "Sale could not be deleted." }, { status: 500 });
    }
    if (count !== 1) return Response.json({ error: "Active sale was not found." }, { status: 404 });
    return Response.json({ success: true });
  } catch (error) {
    console.error("Could not reach Supabase while deleting sale.", error);
    return Response.json({ error: "Sale could not be deleted. Check your connection and try again." }, { status: 502 });
  }
}
