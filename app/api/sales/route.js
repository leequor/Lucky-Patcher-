import { authorizeSalesRight } from "../../lib/sales-access";
import { escapeSaleSearch, parseSaleListParams } from "../../lib/sale-query.mjs";
import { validateSaleInput } from "../../lib/sale-validation.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function mapSale(row) {
  return {
    id: row.saleno,
    transactionNumber: row.saleno,
    customerCode: row.custno,
    customerName: row.customer?.custname || null,
    salespersonId: row.salesperson_id,
    salespersonName: row.salesperson?.name || row.salesperson?.email || null,
    saleDate: row.saledate,
    stamp: row.stamp,
    isDeleted: row.is_deleted,
  };
}

export async function GET(request) {
  const parsed = parseSaleListParams(new URL(request.url).searchParams);
  if (parsed.error) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  const authorization = await authorizeSalesRight(request, "view");
  if (authorization.response) return authorization.response;

  const { search, status, page, pageSize } = parsed.filters;
  const firstRow = (page - 1) * pageSize;

  try {
    let query = authorization.supabase
      .from("sale")
      .select(
        "saleno,custno,saledate,salesperson_id,stamp,is_deleted,customer:customer(custname),salesperson:users(name,email)",
        { count: "exact" },
      )
      .order("stamp", { ascending: false })
      .range(firstRow, firstRow + pageSize - 1);
    if (status === "active") {
      query = query.eq("is_deleted", false);
    } else if (status === "deleted") {
      query = query.eq("is_deleted", true);
    }

    if (search) {
      const pattern = `*${escapeSaleSearch(search)}*`;
      query = query.or(
        `saleno.ilike.${pattern},custno.ilike.${pattern}`,
      );
    }

    const { data, error, count } = await query;
    if (error) {
      console.error("Could not load sales.", error);
      return Response.json(
        { error: "Sales could not be loaded. Please try again." },
        { status: 500 },
      );
    }

    return Response.json({
      sales: (data || []).map(mapSale),
      total: count || 0,
      page,
      pageSize,
    });
  } catch (error) {
    console.error("Could not reach Supabase while loading sales.", error);
    return Response.json(
      { error: "Sales could not be loaded. Check your connection and try again." },
      { status: 502 },
    );
  }
}

export async function POST(request) {
  const authorization = await authorizeSalesRight(request, "add");
  if (authorization.response) return authorization.response;

  let input;
  try {
    input = await request.json();
  } catch {
    return Response.json({ error: "Submit valid sale details." }, { status: 400 });
  }

  const validation = validateSaleInput(input);
  if (validation.errors) {
    return Response.json(
      { error: "Check the highlighted sale fields.", errors: validation.errors },
      { status: 422 },
    );
  }

  try {
    const { data: nextNumber, error: numberError } =
      await authorization.supabase.rpc("next_sale_number");

    if (numberError || !nextNumber) {
      console.error("Could not generate a sale transaction number.", numberError);
      return Response.json(
        { error: "A sale transaction number could not be generated." },
        { status: 500 },
      );
    }

    const { data, error } = await authorization.supabase
      .from("sale")
      .insert({
        saleno: nextNumber,
        custno: validation.value.customerCode,
        salesperson_id: validation.value.salespersonId,
        saledate: validation.value.saleDate,
      })
      .select(
        "saleno,custno,saledate,salesperson_id,stamp,is_deleted,customer:customer(custname),salesperson:users(name,email)",
      )
      .single();

    if (error?.code === "23503") {
      return Response.json(
        { error: "The customer or salesperson is not available." },
        { status: 409 },
      );
    }
    if (error?.code === "23505") {
      return Response.json(
        { error: "A sale with this transaction number already exists." },
        { status: 409 },
      );
    }
    if (error) {
      console.error("Could not create sale.", error);
      return Response.json({ error: "Sale could not be created." }, { status: 500 });
    }

    return Response.json({ sale: mapSale(data) }, { status: 201 });
  } catch (error) {
    console.error("Could not reach Supabase while creating a sale.", error);
    return Response.json(
      { error: "Sale could not be created. Check your connection and try again." },
      { status: 502 },
    );
  }
}
