import { authorizeCustomerView } from "../../lib/customer-access";
import { authorizeProductView } from "../../lib/product-access";
import { authorizeSalesRight } from "../../lib/sales-access";
import { aggregateBalances, parseReportParams } from "../../lib/report-ranking.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function money(value) {
  return Number(value).toFixed(2);
}

export async function GET(request) {
  const url = new URL(request.url);
  const report = url.searchParams.get("report") || "";
  const parsed = parseReportParams(url.searchParams);
  if (parsed.error) return Response.json({ error: parsed.error }, { status: 400 });
  const { limit, startDate, endDate } = parsed.filters;

  if (report === "top-customers") {
    const authorization = await authorizeCustomerView(request);
    if (authorization.response) return authorization.response;
    try {
      let salesQuery = authorization.supabase
        .from("sale")
        .select("saleno,custno,saledate,customer:customer(custname)")
        .eq("is_deleted", false);
      if (startDate) salesQuery = salesQuery.gte("saledate", startDate);
      if (endDate) salesQuery = salesQuery.lte("saledate", endDate);
      const { data: sales, error: salesError } = await salesQuery;
      if (salesError) throw salesError;

      const numbers = (sales || []).map((sale) => sale.saleno);
      const { data: details, error: detailError } = await authorization.supabase
        .from("sale_detail")
        .select("saleno,quantity,unitprice")
        .eq("is_deleted", false)
        .in("saleno", numbers);
      if (detailError) throw detailError;

      const totals = new Map();
      for (const detail of details || []) {
        const sale = (sales || []).find((row) => row.saleno === detail.saleno);
        if (!sale) continue;
        const current = totals.get(sale.custno) || {
          code: sale.custno,
          name: sale.customer?.custname || sale.custno,
          revenue: 0,
          sales: new Set(),
        };
        current.revenue += Number(detail.quantity) * Number(detail.unitprice);
        current.sales.add(detail.saleno);
        totals.set(sale.custno, current);
      }
      const rows = [...totals.values()]
        .map((row) => ({ code: row.code, name: row.name, saleCount: row.sales.size, revenue: money(row.revenue) }))
        .sort((a, b) => Number(b.revenue) - Number(a.revenue))
        .slice(0, limit);
      return Response.json({ title: "Top Customers", rows });
    } catch (error) {
      console.error("Could not generate top-customer report.", error);
      return Response.json({ error: "Top customer report could not be generated." }, { status: 500 });
    }
  }

  if (report === "top-products") {
    const authorization = await authorizeProductView(request);
    if (authorization.response) return authorization.response;
    try {
      let salesQuery = authorization.supabase
        .from("sale")
        .select("saleno,saledate")
        .eq("is_deleted", false);
      if (startDate) salesQuery = salesQuery.gte("saledate", startDate);
      if (endDate) salesQuery = salesQuery.lte("saledate", endDate);
      const { data: sales, error: salesError } = await salesQuery;
      if (salesError) throw salesError;

      const numbers = (sales || []).map((sale) => sale.saleno);
      const { data: details, error: detailError } = await authorization.supabase
        .from("sale_detail")
        .select("prodcode,quantity,unitprice,product:product(description)")
        .eq("is_deleted", false)
        .in("saleno", numbers);
      if (detailError) throw detailError;

      const totals = new Map();
      for (const detail of details || []) {
        const current = totals.get(detail.prodcode) || {
          code: detail.prodcode,
          name: detail.product?.description || detail.prodcode,
          quantity: 0,
          revenue: 0,
        };
        current.quantity += Number(detail.quantity);
        current.revenue += Number(detail.quantity) * Number(detail.unitprice);
        totals.set(detail.prodcode, current);
      }
      const rows = [...totals.values()]
        .map((row) => ({ ...row, revenue: money(row.revenue) }))
        .sort((a, b) => Number(b.revenue) - Number(a.revenue))
        .slice(0, limit);
      return Response.json({ title: "Top Products", rows });
    } catch (error) {
      console.error("Could not generate top-product report.", error);
      return Response.json({ error: "Top product report could not be generated." }, { status: 500 });
    }
  }

  if (report === "balances-transactions" || report === "balances-customers") {
    const authorization = await authorizeSalesRight(request, "view");
    if (authorization.response) return authorization.response;
    try {
      let salesQuery = authorization.supabase
        .from("sale")
        .select("saleno,custno,saledate,customer:customer(custname)")
        .eq("is_deleted", false)
        .order("saledate", { ascending: false });
      if (startDate) salesQuery = salesQuery.gte("saledate", startDate);
      if (endDate) salesQuery = salesQuery.lte("saledate", endDate);
      const { data: sales, error: salesError } = await salesQuery;
      if (salesError) throw salesError;

      const numbers = (sales || []).map((sale) => sale.saleno);
      let detailRows = [];
      let paymentRows = [];
      if (numbers.length > 0) {
        const [detailResult, paymentResult] = await Promise.all([
          authorization.supabase
            .from("sale_detail")
            .select("saleno,quantity,unitprice")
            .eq("is_deleted", false)
            .in("saleno", numbers),
          authorization.supabase
            .from("sale_payment")
            .select("saleno,amount")
            .eq("is_deleted", false)
            .in("saleno", numbers),
        ]);
        if (detailResult.error) throw detailResult.error;
        if (paymentResult.error) throw paymentResult.error;
        detailRows = detailResult.data || [];
        paymentRows = paymentResult.data || [];
      }

      const balances = aggregateBalances(sales, detailRows, paymentRows);
      if (report === "balances-transactions") {
        return Response.json({
          title: "Balance View - Transactions",
          rows: balances.sales
            .filter((row) => row.balance !== 0)
            .map((row) => ({
              ...row,
              total: money(row.total),
              paid: money(row.paid),
              balance: money(row.balance),
            }))
            .slice(0, limit),
        });
      }
      return Response.json({
        title: "Balance View - Customers",
        rows: balances.customers
          .filter((row) => row.balance !== 0)
          .map((row) => ({
            ...row,
            total: money(row.total),
            paid: money(row.paid),
            balance: money(row.balance),
          }))
          .sort((a, b) => Number(b.balance) - Number(a.balance))
          .slice(0, limit),
      });
    } catch (error) {
      console.error("Could not generate balance report.", error);
      return Response.json({ error: "Balance report could not be generated." }, { status: 500 });
    }
  }

  if (report === "top-sales") {
    const authorization = await authorizeSalesRight(request, "view");
    if (authorization.response) return authorization.response;
    try {
      let salesQuery = authorization.supabase
        .from("sale")
        .select("saleno,custno,saledate,customer:customer(custname)")
        .eq("is_deleted", false)
        .order("saledate", { ascending: false });
      if (startDate) salesQuery = salesQuery.gte("saledate", startDate);
      if (endDate) salesQuery = salesQuery.lte("saledate", endDate);
      const { data: sales, error: salesError } = await salesQuery;
      if (salesError) throw salesError;

      const numbers = (sales || []).map((sale) => sale.saleno);
      const { data: details, error: detailError } = await authorization.supabase
        .from("sale_detail")
        .select("saleno,quantity,unitprice")
        .eq("is_deleted", false)
        .in("saleno", numbers);
      if (detailError) throw detailError;

      const totals = new Map();
      for (const detail of details || []) {
        totals.set(detail.saleno, (totals.get(detail.saleno) || 0) + Number(detail.quantity) * Number(detail.unitprice));
      }
      const rows = (sales || [])
        .map((sale) => ({
          transaction: sale.saleno,
          customerCode: sale.custno,
          customerName: sale.customer?.custname || sale.custno,
          saleDate: sale.saledate,
          total: money(totals.get(sale.saleno) || 0),
        }))
        .sort((a, b) => Number(b.total) - Number(a.total))
        .slice(0, limit);
      return Response.json({ title: "Top Sales", rows });
    } catch (error) {
      console.error("Could not generate top-sales report.", error);
      return Response.json({ error: "Top sales report could not be generated." }, { status: 500 });
    }
  }

  return Response.json({ error: "Choose a valid report." }, { status: 400 });
}
