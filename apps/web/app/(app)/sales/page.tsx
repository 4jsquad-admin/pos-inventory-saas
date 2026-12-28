import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { orgContext, peso, qty, text } from "../../../lib/org";
import { friendly, stockAt } from "../../../lib/stock";
import { actionCell, actions, Badge, button, cell, Flash, input, Pager, paginate, row, table, withQuery } from "../../ui";
import { methodLabel, type PaymentMethod } from "../pos/types";

export const dynamic = "force-dynamic";

interface SaleRow {
  id: string;
  slip_no: number;
  status: "completed" | "voided";
  sold_at: string;
  subtotal_centavos: number;
  discount_centavos: number;
  total_centavos: number;
  void_reason: string | null;
  sale_payments: { method: PaymentMethod; amount_centavos: number; reference: string | null }[];
}

interface DayRow {
  item_id: string;
  variant: string;
  qty_sold: number;
  qty_discounted: number | null;
  gross_centavos: number;
  discount_centavos: number;
  net_centavos: number;
  cost_centavos: number;
}

async function voidSale(form: FormData) {
  "use server";
  const { supabase } = await orgContext();
  const path = `/sales?location=${encodeURIComponent(text(form, "location"))}&date=${encodeURIComponent(text(form, "date"))}`;
  const { error } = await supabase.rpc("void_sale", { p_sale: text(form, "sale"), p_reason: text(form, "reason") });
  if (error) redirect(`${path}&error=${encodeURIComponent(friendly(error))}`);
  revalidatePath("/sales");
  redirect(`${path}&ok=${encodeURIComponent("Sale voided and stock put back.")}`);
}

const manilaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());

export default async function SalesPage({
  searchParams,
}: {
  searchParams: Promise<{ location?: string; date?: string; error?: string; ok?: string; ipage?: string; spage?: string }>;
}) {
  const { supabase, locations, items, role } = await orgContext();
  const params = await searchParams;
  const outlets = locations.filter((l) => l.type === "outlet");
  const outlet = outlets.find((l) => l.id === params.location) ?? outlets[0];
  if (!outlet) return <main><h1>Sales</h1><p>Add an outlet first.</p></main>;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(params.date ?? "") ? params.date! : manilaToday();
  const canVoid = ["owner", "admin", "outlet_manager"].includes(role);

  const [{ data: sales, error: e1 }, { data: days, error: e2 }, { stock, batches }] = await Promise.all([
    supabase
      .from("sales")
      .select("id, slip_no, status, sold_at, subtotal_centavos, discount_centavos, total_centavos, void_reason, sale_payments(method, amount_centavos, reference)")
      .eq("location_id", outlet.id)
      .eq("business_date", date)
      .order("slip_no", { ascending: false })
      .returns<SaleRow[]>(),
    supabase
      .from("daily_item_sales")
      .select("item_id, variant, qty_sold, qty_discounted, gross_centavos, discount_centavos, net_centavos, cost_centavos")
      .eq("location_id", outlet.id)
      .eq("business_date", date)
      .order("net_centavos", { ascending: false })
      .returns<DayRow[]>(),
    stockAt(supabase, outlet.id),
  ]);
  if (e1 || e2) throw new Error((e1 ?? e2)!.message);

  const item = new Map(items.map((i) => [i.id, i]));
  const onHand = new Map(stock.map((s) => [s.item_id, Number(s.qty)]));
  const expiringToday = new Map<string, number>();
  for (const b of batches) {
    if (b.status === "expires_today") {
      expiringToday.set(b.item_id, (expiringToday.get(b.item_id) ?? 0) + Number(b.qty_remaining));
    }
  }
  const done = (sales ?? []).filter((s) => s.status === "completed");
  const sum = (f: (s: SaleRow) => number) => done.reduce((t, s) => t + Number(f(s)), 0);
  const byMethod = new Map<PaymentMethod, number>();
  for (const s of done) for (const p of s.sale_payments) byMethod.set(p.method, (byMethod.get(p.method) ?? 0) + Number(p.amount_centavos));
  const itemView = paginate(days ?? [], params.ipage, 15);
  const slipView = paginate(sales ?? [], params.spage, 20);
  const here = { location: outlet.id, date, ipage: itemView.page, spage: slipView.page };
  const totalNet = (days ?? []).reduce((t, d) => t + Number(d.net_centavos), 0);
  const totalCost = (days ?? []).reduce((t, d) => t + Number(d.cost_centavos), 0);

  return (
    <main>
      <h1>Sales</h1>
      <form style={row}>
        <select style={input} name="location" defaultValue={outlet.id}>
          {outlets.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
        <input style={input} type="date" name="date" defaultValue={date} />
        <button style={button}>Show</button>
      </form>
      <Flash error={params.error} ok={params.ok} />

      <div style={{ ...row, margin: "16px 0", gap: 24 }}>
        <Stat label="Sales" value={peso(sum((s) => s.total_centavos))} />
        <Stat label="Orders" value={String(done.length)} />
        <Stat label="Near-expiry discounts" value={peso(sum((s) => s.discount_centavos))} />
        <Stat label="Gross margin" value={totalNet ? `${Math.round(((totalNet - totalCost) / totalNet) * 100)}%` : "–"} />
        {[...byMethod].map(([m, v]) => <Stat key={m} label={methodLabel[m]} value={peso(v)} />)}
      </div>

      <h2>By item</h2>
      <table style={table}>
        <thead>
          <tr>{["Item", "Sold", "On deal", "Net sales", "Discounts", "Cost", "Left now", "Expiring today"].map((h) => <th key={h} style={cell}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {itemView.rows.map((d) => (
            <tr key={`${d.item_id}|${d.variant}`}>
              <td style={cell}>
                {item.get(d.item_id)?.name}
                {d.variant ? <span style={{ color: "#666" }}> · {d.variant}</span> : null}
              </td>
              <td style={cell}>{qty(d.qty_sold)}</td>
              <td style={cell}>{qty(d.qty_discounted ?? 0)}</td>
              <td style={cell}>{peso(Number(d.net_centavos))}</td>
              <td style={cell}>{peso(Number(d.discount_centavos))}</td>
              <td style={cell}>{peso(Number(d.cost_centavos))}</td>
              <td style={cell}>{item.get(d.item_id)?.type === "menu" ? "–" : qty(onHand.get(d.item_id) ?? 0)}</td>
              <td style={cell}>{expiringToday.get(d.item_id) ? <Badge tone="warn">{qty(expiringToday.get(d.item_id))}</Badge> : ""}</td>
            </tr>
          ))}
          {(days ?? []).length === 0 ? <tr><td style={cell} colSpan={8}>No sales on this day.</td></tr> : null}
        </tbody>
      </table>
      <Pager {...itemView} href={(n) => withQuery("/sales", { ...here, ipage: n })} />

      <h2>Order slips</h2>
      <table style={table}>
        <thead>
          <tr>{["Slip", "Time", "Total", "Paid by", "Status", ""].map((h) => <th key={h} style={cell}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {slipView.rows.map((s) => (
            <tr key={s.id} style={{ opacity: s.status === "voided" ? 0.6 : 1 }}>
              <td style={cell}>#{s.slip_no}</td>
              <td style={cell}>{new Date(s.sold_at).toLocaleTimeString("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" })}</td>
              <td style={cell}>
                {peso(Number(s.total_centavos))}
                {Number(s.discount_centavos) > 0 ? <span style={{ fontSize: 13, color: "#666" }}> ({peso(Number(s.discount_centavos))} off)</span> : null}
              </td>
              <td style={cell}>{s.sale_payments.map((p) => methodLabel[p.method]).join(" + ")}</td>
              <td style={cell}>
                {s.status === "voided" ? <Badge tone="bad">Voided: {s.void_reason}</Badge> : <Badge tone="ok">Paid</Badge>}
              </td>
              <td style={actionCell}>
                {canVoid && s.status === "completed" && date === manilaToday() ? (
                  <form action={voidSale} style={actions}>
                    <input type="hidden" name="location" value={outlet.id} />
                    <input type="hidden" name="date" value={date} />
                    <input type="hidden" name="sale" value={s.id} />
                    <input style={input} name="reason" placeholder="Reason" required size={12} />
                    <button style={{ ...button, background: "#b00020" }}>Void</button>
                  </form>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Pager {...slipView} href={(n) => withQuery("/sales", { ...here, spage: n })} />
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ border: "1px solid #ddd", borderRadius: 10, padding: "10px 14px", minWidth: 120 }}>
      <div style={{ fontSize: 13, color: "#666" }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 600 }}>{value}</div>
    </div>
  );
}
