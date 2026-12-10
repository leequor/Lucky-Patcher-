export async function saleRpc(supabase, name, args, status = 200) {
  try {
    const { data, error } = await supabase.rpc(name, args);
    if (error) {
      const statusCode = ({ "42501": 403, P0002: 404, "23505": 409, "40P01": 409, "40001": 409,
        "23503": 409, "23514": 409, "22003": 422, "22007": 422,
        "22008": 422, "22023": 422, "22P02": 422 })[error.code] || 500;
      // Only our P0002/22023/23514 messages are suitable for the user.
      const message = ["P0002", "22023", "23514"].includes(error.code)
        ? error.message
        : statusCode === 403 ? "You do not have access to this sales action."
          : ["40P01", "40001"].includes(error.code) ? "Another change conflicted with this sale. Reload and retry with the same payment request ID."
            : error.code === "23505" ? "This product, receipt reference, or request already exists."
            : error.code === "23503" ? "Choose an available customer, employee, or product."
              : statusCode === 422 ? "Check the submitted values and supported amounts."
                : "The sales operation could not be completed.";
      return Response.json({ error: message }, { status: statusCode });
    }
    if (data === null || data === undefined) {
      return Response.json({ error: "The saved sales result could not be verified. Reload before retrying." }, { status: 502 });
    }
    return Response.json(data, { status });
  } catch {
    return Response.json({ error: "Sales could not be reached. Reload before retrying a payment." }, { status: 502 });
  }
}

export async function saleInput(request, validate) {
  let input;
  try { input = await request.json(); }
  catch { return { response: Response.json({ error: "Submit valid JSON." }, { status: 400 }) }; }
  const result = validate(input);
  if (result.errors) return { response: Response.json({ error: result.errors.form || "Check the highlighted fields.", errors: result.errors }, { status: 422 }) };
  return result;
}

export function validSaleId(id) {
  return typeof id === "string" && id.length > 0 && id.length <= 40 && !/[\x00-\x1f]/.test(id);
}

export function validDetailId(id) {
  return typeof id === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
}
