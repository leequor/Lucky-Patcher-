import { authorizeSalesRight } from "../../../../lib/sales-access";
import { validateSaleDetailInput } from "../../../../lib/sale-detail-validation.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function mapDetail(row) {
  return {
    id: row.id,
    productCode: row.prodcode,
    productDescription: row.product?.description || null,
    productUnit: row.product?.unit || null,
    quantity: row.quantity,
    unitPrice: row.unitprice,
    lineTotal: String((Number(row.quantity) * Number(row.unitprice)).toFixed(2)),
    isDeleted: row.is_deleted,
  };
}

export async function GET(request, { params }) {
  const authorization = await authorizeSalesRight(request, "view");
  if (authorization.response) return authorization.response;
  const { id } = await params;
  if (!id) return Response.json({ error: "Choose a valid sale." }, { status: 400 });
  const status = new URL(request.url).searchParams.get("status") || "active";
  if (!["active", "deleted"].includes(status)) {
    return Response.json({ error: "Choose a valid line-item status." }, { status: 400 });
  }

  try {
    const { data, error } = await authorization.supabase
      .from("sale_detail")
      .select("id,prodcode,quantity,unitprice,is_deleted,product:product(description,unit)")
      .eq("saleno", id)
      .eq("is_deleted", status === "deleted")
      .order("stamp", { ascending: true });
    if (error) {
      console.error("Could not load sale details.", error);
      return Response.json({ error: "Sale details could not be loaded." }, { status: 500 });
    }
    return Response.json({ details: (data || []).map(mapDetail) });
  } catch (error) {
    console.error("Could not reach Supabase while loading sale details.", error);
    return Response.json({ error: "Sale details could not be loaded. Check your connection and try again." }, { status: 502 });
  }
}

export async function POST(request, { params }) {
  const authorization = await authorizeSalesRight(request, "add");
  if (authorization.response) return authorization.response;
  const { id } = await params;
  if (!id) return Response.json({ error: "Choose a valid sale." }, { status: 400 });

  let input;
  try {
    input = await request.json();
  } catch {
    return Response.json({ error: "Submit valid sale detail information." }, { status: 400 });
  }
  const validation = validateSaleDetailInput(input);
  if (validation.errors) {
    return Response.json({ error: "Check the highlighted line-item fields.", errors: validation.errors }, { status: 422 });
  }

  try {
    const { data: saleRows, error: saleError } = await authorization.supabase
      .from("sale")
      .select("saledate")
      .eq("saleno", id)
      .eq("is_deleted", false)
      .limit(1);
    if (saleError || !saleRows?.length) {
      if (saleError) console.error("Could not load sale for line-item pricing.", saleError);
      return Response.json({ error: "The sale could not be found." }, { status: 404 });
    }

    const saleDate = saleRows[0].saledate;
    const { data: prices, error: priceError } = await authorization.supabase
      .rpc("get_product_price_as_of", {
        p_prodcode: validation.value.productCode,
        p_as_of_date: saleDate,
      });
    if (priceError) {
      console.error("Could not resolve the line-item price.", priceError);
      return Response.json({ error: "The product price could not be loaded." }, { status: 500 });
    }
    if (!prices?.length) {
      return Response.json(
        { error: "No product price applies on this sale date.", errors: { productCode: "Choose a product with a price." } },
        { status: 409 },
      );
    }

    const { count, error } = await authorization.supabase
      .from("sale_detail")
      .insert({
        saleno: id,
        prodcode: validation.value.productCode,
        quantity: Number(validation.value.quantity),
        unitprice: prices[0].unitprice,
        is_deleted: false,
      }, { count: "exact" });
    if (error?.code === "23505") {
      return Response.json(
        { error: "This product is already on the sale.", errors: { productCode: "Choose a different product." } },
        { status: 409 },
      );
    }
    if (error?.code === "23503") {
      return Response.json({ error: "The sale or product is not available.", errors: { productCode: "Choose an available product." } }, { status: 409 });
    }
    if (error) {
      console.error("Could not add sale detail.", error);
      return Response.json({ error: "Line item could not be added." }, { status: 500 });
    }
    if (count !== 1) return Response.json({ error: "Line item could not be verified." }, { status: 502 });
    return Response.json({ success: true }, { status: 201 });
  } catch (error) {
    console.error("Could not reach Supabase while adding sale detail.", error);
    return Response.json({ error: "Line item could not be added. Check your connection and try again." }, { status: 502 });
  }
}
