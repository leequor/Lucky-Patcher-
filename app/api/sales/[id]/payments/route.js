import { authorizeSalesRight } from "../../../../lib/sales-access";
import { validateSalePaymentInput } from "../../../../lib/sale-payment-validation.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function mapPayment(row) {
  return {
    id: row.id,
    paymentDate: row.payment_date,
    amount: row.amount,
    method: row.method,
    reference: row.reference,
  };
}

async function loadSaleTotals(supabase, saleId) {
  const [saleResult, detailResult, paymentResult] = await Promise.all([
    supabase
      .from("sale")
      .select("saleno,saledate")
      .eq("saleno", saleId)
      .eq("is_deleted", false)
      .limit(1),
    supabase
      .from("sale_detail")
      .select("quantity,unitprice")
      .eq("saleno", saleId)
      .eq("is_deleted", false),
    supabase
      .from("sale_payment")
      .select("amount")
      .eq("saleno", saleId)
      .eq("is_deleted", false),
  ]);

  if (saleResult.error) throw saleResult.error;
  if (detailResult.error) throw detailResult.error;
  if (paymentResult.error) throw paymentResult.error;
  if (!saleResult.data?.length) return null;

  const total = (detailResult.data || []).reduce(
    (sum, row) => sum + Number(row.quantity) * Number(row.unitprice),
    0,
  );
  const paid = (paymentResult.data || []).reduce(
    (sum, row) => sum + Number(row.amount),
    0,
  );
  return {
    saleDate: saleResult.data[0].saledate,
    total: total.toFixed(2),
    paid: paid.toFixed(2),
    balance: (total - paid).toFixed(2),
  };
}

export async function GET(request, { params }) {
  const authorization = await authorizeSalesRight(request, "view");
  if (authorization.response) return authorization.response;
  const { id } = await params;
  if (!id) return Response.json({ error: "Choose a valid sale." }, { status: 400 });

  try {
    const totals = await loadSaleTotals(authorization.supabase, id);
    if (!totals) return Response.json({ error: "The sale could not be found." }, { status: 404 });

    const { data, error } = await authorization.supabase
      .from("sale_payment")
      .select("id,payment_date,amount,method,reference")
      .eq("saleno", id)
      .eq("is_deleted", false)
      .order("payment_date", { ascending: false })
      .order("stamp", { ascending: false });
    if (error) {
      console.error("Could not load sale payments.", error);
      return Response.json({ error: "Payments could not be loaded." }, { status: 500 });
    }

    return Response.json({
      payments: (data || []).map(mapPayment),
      ...totals,
    });
  } catch (error) {
    console.error("Could not reach Supabase while loading sale payments.", error);
    return Response.json({ error: "Payments could not be loaded. Check your connection and try again." }, { status: 502 });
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
    return Response.json({ error: "Submit valid payment details." }, { status: 400 });
  }

  const validation = validateSalePaymentInput(input);
  if (validation.errors) {
    return Response.json(
      { error: "Check the highlighted payment fields.", errors: validation.errors },
      { status: 422 },
    );
  }

  try {
    const totals = await loadSaleTotals(authorization.supabase, id);
    if (!totals) return Response.json({ error: "The sale could not be found." }, { status: 404 });
    if (validation.value.paymentDate < totals.saleDate) {
      return Response.json(
        { error: "Payment date cannot be before the sale date.", errors: { paymentDate: "Choose the sale date or a later date." } },
        { status: 422 },
      );
    }
    if (Number(totals.total) <= 0) {
      return Response.json(
        { error: "The sale must have at least one line item before payment.", errors: { amount: "Add a sale line item first." } },
        { status: 409 },
      );
    }
    if (Number(validation.value.amount) > Number(totals.balance)) {
      return Response.json(
        {
          error: `Payment cannot exceed the remaining balance of ${totals.balance}.`,
          errors: { amount: `Enter ${totals.balance} or less.` },
        },
        { status: 409 },
      );
    }

    const { count, error } = await authorization.supabase
      .from("sale_payment")
      .insert({
        saleno: id,
        payment_date: validation.value.paymentDate,
        amount: validation.value.amount,
        method: validation.value.method,
        reference: validation.value.reference,
        is_deleted: false,
      }, { count: "exact" });
    if (error?.code === "23503") {
      return Response.json({ error: "The sale could not be found." }, { status: 404 });
    }
    if (error) {
      console.error("Could not record sale payment.", error);
      return Response.json({ error: "Payment could not be recorded." }, { status: 500 });
    }
    if (count !== 1) {
      return Response.json({ error: "Payment could not be verified." }, { status: 502 });
    }
    return Response.json({ success: true }, { status: 201 });
  } catch (error) {
    console.error("Could not reach Supabase while recording sale payment.", error);
    return Response.json({ error: "Payment could not be recorded. Check your connection and try again." }, { status: 502 });
  }
}
