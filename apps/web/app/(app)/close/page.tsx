import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { orgContext, text } from "../../../lib/org";
import { Modal } from "../../Modal";
import { Badge, button, cell, Flash, formActions, input, row, table, withQuery } from "../../ui";
import { methodLabel, type PaymentMethod } from "../pos/types";
import { CashCounter } from "./CashCounter";

export const dynamic = "force-dynamic";

interface Summary {
  sales_count: number;
  sales_total_centavos: number;
  discount_centavos: number;
  voids_count: number;
  voids_total_centavos: number;
  cash_sales_centavos: number;
  other_payments: Partial<Record<PaymentMethod, number>>;
}

interface Close {
  id: string;
  business_date: string;
  opening_float_centavos: number;
  cash_sales_centavos: number;
  expected_cash_centavos: number;
  counted_cash_centavos: number;
  difference_centavos: number;
  other_payments: Partial<Record<PaymentMethod, number>>;
  sales_count: number;
  sales_total_centavos: number;
  voids_count: number;
  denominations: Record<string, number>;
  note: string | null;
  closed_at: string;
}

const peso = (c: number) => `₱${(c / 100).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const manilaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
const longDate = (d: string) => new Intl.DateTimeFormat("en-PH", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(d));
const time = (iso: string) => new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

function DiffBadge({ c }: { c: number }) {
  if (c === 0) return <Badge tone="ok">Balanced</Badge>;
  return <Badge tone="bad">{c < 0 ? "Short" : "Over"} {peso(Math.abs(c))}</Badge>;
}

function back(form: FormData, kind: "ok" | "error", message: string, extra: Record<string, string> = {}): never {
  redirect(withQuery("/close", { location: text(form, "location"), date: text(form, "date"), ...extra, [kind]: message }));
}

async function closeDay(form: FormData) {
  "use server";
  const { supabase } = await orgContext();
  const float = Math.round(Number(text(form, "float").replace(/[,₱\s]/g, "")) * 100);
  if (!Number.isFinite(float) || float < 0) back(form, "error", "Enter the opening float in pesos.");
  let denominations: unknown = {};
  try {
    denominations = JSON.parse(text(form, "denominations") || "{}");
  } catch {
    denominations = {};
  }
  const { error } = await supabase.rpc("close_day", {
    p_location: text(form, "location"),
    p_date: text(form, "date"),
    p_opening_float: float,
    p_counted: Number(text(form, "counted")),
    p_denominations: denominations,
    p_note: text(form, "note") || null,
  });
  if (error) back(form, "error", error.message);
  revalidatePath("/close");
  back(form, "ok", "Day closed. No more sales can be recorded for this day.");
}

async function reopenDay(form: FormData) {
  "use server";
  const { supabase } = await orgContext();
  const { error } = await supabase.rpc("reopen_day", { p_close: text(form, "close"), p_reason: text(form, "reason") });
  if (error) back(form, "error", error.message, { reopen: "1" });
  revalidatePath("/close");
  back(form, "ok", "Day reopened. Close it again when you're done.");
}

export default async function CloseDayPage({
  searchParams,
}: {
  searchParams: Promise<{ location?: string; date?: string; error?: string; ok?: string; reopen?: string }>;
}) {
  const { supabase, locations, role } = await orgContext();
  const params = await searchParams;
  const outlets = locations.filter((l) => l.type === "outlet");
  const outlet = outlets.find((l) => l.id === params.location) ?? outlets[0];
  if (!outlet) return <main><h1>Close day</h1><p>Add an outlet first.</p></main>;
  if (!["owner", "admin", "outlet_manager", "cashier"].includes(role)) {
    return <main><h1>Close day</h1><p>Only cashiers, outlet managers, admins and owners can close the till.</p></main>;
  }
  const today = manilaToday();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(params.date ?? "") && params.date! <= today ? params.date! : today;
  const canReopen = role === "owner" || role === "admin";

  const [{ data: summary, error: e1 }, { data: closes, error: e2 }] = await Promise.all([
    supabase.rpc("day_summary", { p_location: outlet.id, p_date: date }),
    supabase
      .from("day_closes")
      .select("id, business_date, opening_float_centavos, cash_sales_centavos, expected_cash_centavos, counted_cash_centavos, difference_centavos, other_payments, sales_count, sales_total_centavos, voids_count, denominations, note, closed_at")
      .eq("location_id", outlet.id)
      .order("business_date", { ascending: false })
      .limit(14),
  ]);
  if (e1 || e2) throw new Error((e1 ?? e2)!.message);
  const s = summary as Summary;
  const history = (closes ?? []) as Close[];
  const closed = history.find((c) => c.business_date === date);
  const lastFloat = history[0] ? String(history[0].opening_float_centavos / 100) : "";
  const here = { location: outlet.id, date };
  const other = (o: Partial<Record<PaymentMethod, number>>) =>
    Object.entries(o).map(([m, v]) => (
      <tr key={m}>
        <td style={cell}>{methodLabel[m as PaymentMethod] ?? m}</td>
        <td style={{ ...cell, textAlign: "right" }}>{peso(v ?? 0)}</td>
      </tr>
    ));

  return (
    <main>
      <Flash error={params.error} ok={params.ok} />
      <h1>Close day</h1>
      <p style={{ color: "#555" }}>
        Count the cash drawer at closing. Once a day is closed, no more sales or voids can be recorded for it unless an owner or
        admin reopens it.
      </p>
      <form action="/close" style={{ ...row, margin: "8px 0 16px" }}>
        <label style={{ display: "grid", gap: 4 }}>
          Outlet
          <select style={input} name="location" defaultValue={outlet.id}>
            {outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </label>
        <label style={{ display: "grid", gap: 4 }}>
          Day
          <input style={input} type="date" name="date" defaultValue={date} max={today} />
        </label>
        <button style={button}>Show</button>
      </form>

      <h2>{longDate(date)}{closed ? " · closed" : date === today ? " · so far" : ""}</h2>
      <div style={{ display: "flex", gap: 32, flexWrap: "wrap", alignItems: "flex-start" }}>
        <table style={{ ...table, width: 360 }}>
          <tbody>
            <tr><td style={cell}>Sales</td><td style={{ ...cell, textAlign: "right" }}>{closed?.sales_count ?? s.sales_count}</td></tr>
            <tr><td style={cell}>Sales total</td><td style={{ ...cell, textAlign: "right" }}>{peso(closed?.sales_total_centavos ?? s.sales_total_centavos)}</td></tr>
            <tr><td style={cell}>Discounts given</td><td style={{ ...cell, textAlign: "right" }}>{peso(s.discount_centavos)}</td></tr>
            <tr><td style={cell}>Voided sales</td><td style={{ ...cell, textAlign: "right" }}>{closed?.voids_count ?? s.voids_count}{s.voids_count ? ` (${peso(s.voids_total_centavos)})` : ""}</td></tr>
            <tr><td style={{ ...cell, fontWeight: 600 }}>Cash sales (less change)</td><td style={{ ...cell, textAlign: "right", fontWeight: 600 }}>{peso(closed?.cash_sales_centavos ?? s.cash_sales_centavos)}</td></tr>
            {other(closed?.other_payments ?? s.other_payments)}
          </tbody>
        </table>

        {closed ? (
          <div style={{ minWidth: 360 }}>
            <table style={{ ...table, width: 360 }}>
              <tbody>
                <tr><td style={cell}>Opening float</td><td style={{ ...cell, textAlign: "right" }}>{peso(closed.opening_float_centavos)}</td></tr>
                <tr><td style={cell}>Should be in the drawer</td><td style={{ ...cell, textAlign: "right" }}>{peso(closed.expected_cash_centavos)}</td></tr>
                <tr><td style={{ ...cell, fontWeight: 600 }}>Cash counted</td><td style={{ ...cell, textAlign: "right", fontWeight: 600 }}>{peso(closed.counted_cash_centavos)}</td></tr>
                <tr><td style={cell}>Result</td><td style={{ ...cell, textAlign: "right" }}><DiffBadge c={closed.difference_centavos} /></td></tr>
                {closed.note ? <tr><td style={cell}>Note</td><td style={{ ...cell, textAlign: "right" }}>{closed.note}</td></tr> : null}
                <tr><td style={cell}>Closed at</td><td style={{ ...cell, textAlign: "right" }}>{time(closed.closed_at)}</td></tr>
              </tbody>
            </table>
            {canReopen ? (
              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <Link href={withQuery("/close", { ...here, reopen: "1" })} scroll={false} style={{ ...button, background: "#fff", color: "#111", border: "1px solid #bbb", textDecoration: "none" }}>
                  Reopen this day
                </Link>
              </div>
            ) : null}
          </div>
        ) : (
          <form action={closeDay} style={{ minWidth: 360 }}>
            <input type="hidden" name="location" value={outlet.id} />
            <input type="hidden" name="date" value={date} />
            <CashCounter cashSalesCentavos={s.cash_sales_centavos} defaultFloat={lastFloat} />
          </form>
        )}
      </div>

      <h2>Recent closings at {outlet.name}</h2>
      <table style={table}>
        <thead>
          <tr>
            <th style={cell}>Day</th>
            <th style={{ ...cell, textAlign: "right" }}>Sales total</th>
            <th style={{ ...cell, textAlign: "right" }}>Should be</th>
            <th style={{ ...cell, textAlign: "right" }}>Counted</th>
            <th style={cell}>Result</th>
            <th style={cell}>Note</th>
          </tr>
        </thead>
        <tbody>
          {history.map((c) => (
            <tr key={c.id}>
              <td style={cell}><Link href={withQuery("/close", { location: outlet.id, date: c.business_date })}>{longDate(c.business_date)}</Link></td>
              <td style={{ ...cell, textAlign: "right" }}>{peso(c.sales_total_centavos)}</td>
              <td style={{ ...cell, textAlign: "right" }}>{peso(c.expected_cash_centavos)}</td>
              <td style={{ ...cell, textAlign: "right" }}>{peso(c.counted_cash_centavos)}</td>
              <td style={cell}><DiffBadge c={c.difference_centavos} /></td>
              <td style={cell}>{c.note ?? ""}</td>
            </tr>
          ))}
          {history.length === 0 ? <tr><td style={cell} colSpan={6}>No closings yet.</td></tr> : null}
        </tbody>
      </table>

      {closed && canReopen && params.reopen ? (
        <Modal title={`Reopen ${longDate(date)}?`} closeHref={withQuery("/close", here)}>
          <p>The count is removed and sales can be recorded again. The old count stays in the activity log.</p>
          <form action={reopenDay}>
            <input type="hidden" name="close" value={closed.id} />
            <input type="hidden" name="location" value={outlet.id} />
            <input type="hidden" name="date" value={date} />
            <label style={{ display: "grid", gap: 4 }}>
              Reason
              <input style={input} name="reason" required placeholder="e.g. a late sale wasn't recorded" />
            </label>
            <div style={formActions}>
              <Link href={withQuery("/close", here)} scroll={false} style={{ ...button, background: "#fff", color: "#111", border: "1px solid #bbb", textDecoration: "none" }}>Cancel</Link>
              <button style={button}>Reopen</button>
            </div>
          </form>
        </Modal>
      ) : null}
    </main>
  );
}
