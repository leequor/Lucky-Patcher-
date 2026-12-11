
import { authorizeCustomerRight } from "../../lib/customer-access";
import { parseCustomerListParams } from "../../lib/customer-query.mjs";
import { validateCustomerInput } from "../../lib/customer-validation.mjs";
import { CUSTOMER_COLUMNS, customerDatabaseError } from "../../lib/customer-response.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const parsed = parseCustomerListParams(new URL(request.url).searchParams);

  if (parsed.error) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  const { search, status, payTerms, page, pageSize } = parsed.filters;

  const authorization = await authorizeCustomerRight(
    request,
    "view",
  );

  if (authorization.response) {
    return authorization.response;
  }

  const firstRow = (page - 1) * pageSize;

  if (
    !Number.isSafeInteger(firstRow) ||
    !Number.isSafeInteger(firstRow + pageSize - 1)
  ) {
    return Response.json(
      { error: "The requested page is outside the supported range." },
      { status: 400 },
    );
  }

  try {
    const { data, error } = await authorization.supabase.rpc("erp_catalogue_list", {
      p_entity: "customer", p_search: search, p_filter: payTerms,
      p_status: status, p_page: page, p_page_size: pageSize,
    });

    if (error) {
      if (error.code === "42501") return Response.json({ error: "Only administrators can view deleted customers." }, { status: 403 });
      console.error("Could not load customer records.", error);

      return Response.json(
        { error: "Customers could not be loaded. Please try again." },
        { status: 500 },
      );
    }

    return Response.json({
      customers: data.records,
      total: data.total,
      counts: data.counts,
      page,
      pageSize,
    });
  } catch (error) {
    console.error("Could not reach Supabase while loading customers.", error);

    return Response.json(
      { error: "Customers could not be loaded. Check your connection and try again." },
      { status: 502 },
    );
  }
}

export async function POST(request) {
  const authorization = await authorizeCustomerRight(request, "add");

  if (authorization.response) {
    return authorization.response;
  }

  let input;

  try {
    input = await request.json();
  } catch {
    return Response.json({ error: "Submit valid customer details." }, { status: 400 });
  }

  const validation = validateCustomerInput(input);

  if (validation.errors) {
    return Response.json(
      { error: "Check the highlighted customer fields.", errors: validation.errors },
      { status: 422 },
    );
  }

  try {
    const { data, error } = await authorization.supabase
  .from("customer")
  .insert({
    custno: validation.value.code,
    custname: validation.value.name,
    address: validation.value.address,
    payterm: validation.value.pay_terms,
  })
  .select(CUSTOMER_COLUMNS)
  .single();

    const failure = customerDatabaseError(error);
    if (failure) return failure;

    if (error) {
      console.error("Could not create customer.", error);
      return Response.json({ error: "Customer could not be created." }, { status: 500 });
    }

    return Response.json({ customer: data }, { status: 201 });
  } catch (error) {
    console.error("Could not reach Supabase while creating a customer.", error);

    return Response.json(
      { error: "Customer could not be created. Check your connection and try again." },
      { status: 502 },
    );
  }
}
