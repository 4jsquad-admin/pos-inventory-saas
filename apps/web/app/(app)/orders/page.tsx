import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { num, orgContext, qty, text } from "../../../lib/org";
import { friendly, stockAt } from "../../../lib/stock";
import { Badge, button, cell, Flash, formActions, input, row, table, withQuery } from "../../ui";

export const dynamic = "force-dynamic";

const PLACERS = ["owner", "admin", "outlet_manager"];
const FILLERS = ["owner", "admin", "commissary_manager"];

interface Order {
  id: string;
  location_id: string;
  delivery_date: string;
  status: "open" | "dispatched";
  note: string | null;
  updated_at: string;
  outlet_order_lines: { item_id: string; qty: number }[];
}

const manilaDay = (offset = 0) => {
  const d = new Date(Date.now() + offset * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(d);
};
const longDate = (d: string) => new Intl.DateTimeFormat("en-PH", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(d));

function back(view: string, location: string, date: string, kind: "ok" | "error", message: string): never {
  redirect(withQuery("/orders", { view, location, date, [kind]: message }));
}

async function saveOrder(form: FormData) {
  "use server";
  const { supabase } = await orgContext();
  const location = text(form, "location");
  const date = text(form, "date");
  const lines: { item_id: string; qty: number }[] = [];
  try {
    for (const [key] of form.entries()) {
      if (!key.startsWith("q_")) continue;
      const n = num(form, key);
      if (n) lines.push({ item_id: key.slice(2), qty: n });
    }
  } catch (e) {
    back("place", location, date, "error", (e as Error).message);
  }
  const { error } = await supabase.rpc("save_order", { p_location: location, p_delivery_date: date, p_lines: lines, p_note: text(form, "note") || null });
  if (error) back("place", location, date, "error", friendly(error));
  revalidatePath("/orders");
  back("place", location, date, "ok", lines.length ? "Order saved. The commissary can see it now." : "Order withdrawn.");
}

async function dispatchOrder(form: FormData) {
  "use server";
  const { supabase } = await orgContext();
  const date = text(form, "date");
  const { error } = await supabase.rpc("dispatch_order", { p_order: text(form, "order"), p_from: text(form, "from") });
  if (error) back("fill", "", date, "error", friendly(error));
  revalidatePath("/orders");
  revalidatePath("/deliveries");
  back("fill", "", date, "ok", "Dispatched. The outlet can confirm it under Deliveries.");
}

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; location?: string; date?: string; error?: string; ok?: string }>;
}) {
  const { supabase, org, locations, items, role } = await orgContext();
  const params = await searchParams;
  const canPlace = PLACERS.includes(role);
  const canFill = FILLERS.includes(role);
  if (!canPlace && !canFill) return <main><h1>Orders</h1><p>Only managers, admins and owners can see orders.</p></main>;

  const view = params.view === "fill" && canFill ? "fill" : params.view === "place" && canPlace ? "place" : canPlace && role === "outlet_manager" ? "place" : canFill ? "fill" : "place";
  const outlets = locations.filter((l) => l.type === "outlet");
  const commissary = locations.find((l) => l.type === "commissary");
  const today = manilaDay();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(params.date ?? "") && params.date! >= today ? params.date! : manilaDay(1);
  const byId = new Map(items.map((i) => [i.id, i]));
  const orderable = items.filter((i) => i.type !== "menu");

  const tab = (v: string, label: string, show: boolean) =>
    show ? (
      <Link
        href={withQuery("/orders", { view: v, date })}
        style={{ padding: "8px 14px", borderRadius: 6, textDecoration: "none", color: view === v ? "white" : "#111", background: view === v ? "#111" : "#eee" }}
      >
        {label}
      </Link>
    ) : null;

  const header = (
    <>
      <Flash error={params.error} ok={params.ok} />
      <h1>Next-day orders</h1>
      <nav style={{ display: "flex", gap: 8, margin: "8px 0 16px" }}>
        {tab("place", "Place an outlet order", canPlace)}
        {tab("fill", "Orders to fill (commissary)", canFill)}
      </nav>
    </>
  );

  if (view === "place") {
    const outlet = outlets.find((o) => o.id === params.location) ?? outlets[0];
    if (!outlet) return <main>{header}<p>Add an outlet first.</p></main>;
    const [{ data: orders, error }, { stock }] = await Promise.all([
      supabase
        .from("outlet_orders")
        .select("id, location_id, delivery_date, status, note, updated_at, outlet_order_lines(item_id, qty)")
        .eq("organization_id", org.id)
        .eq("location_id", outlet.id)
        .eq("delivery_date", date)
        .returns<Order[]>(),
      stockAt(supabase, outlet.id),
    ]);
    if (error) throw new Error(error.message);
    const order = orders?.[0];
    const ordered = new Map((order?.outlet_order_lines ?? []).map((l) => [l.item_id, Number(l.qty)]));
    const onHand = new Map(stock.map((s) => [s.item_id, Number(s.qty)]));
    const locked = order?.status === "dispatched";
    const groups = new Map<string, typeof orderable>();
    for (const i of orderable) {
      const k = i.category ?? "Other";
      groups.set(k, [...(groups.get(k) ?? []), i]);
    }

    return (
      <main>
        {header}
        <form action="/orders" style={{ ...row, marginBottom: 16 }}>
          <input type="hidden" name="view" value="place" />
          <label style={{ display: "grid", gap: 4 }}>
            Outlet
            <select style={input} name="location" defaultValue={outlet.id}>
              {outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </label>
          <label style={{ display: "grid", gap: 4 }}>
            Delivery date
            <input style={input} type="date" name="date" defaultValue={date} min={today} />
          </label>
          <button style={button}>Show</button>
        </form>
        <h2>
          {outlet.name}, delivery {longDate(date)}{" "}
          {order ? <Badge tone={locked ? "ok" : "info"}>{locked ? "Dispatched" : "Order sent to commissary"}</Badge> : <Badge tone="warn">Not ordered yet</Badge>}
        </h2>
        {locked ? <p>The commissary has dispatched this order, so it can&apos;t be changed. Confirm it under Deliveries when it arrives.</p> : null}
        <form action={saveOrder}>
          <input type="hidden" name="location" value={outlet.id} />
          <input type="hidden" name="date" value={date} />
          <table style={table}>
            <thead>
              <tr>
                <th style={cell}>Item</th>
                <th style={{ ...cell, textAlign: "right" }}>On hand now</th>
                <th style={{ ...cell, textAlign: "right" }}>Par</th>
                <th style={{ ...cell, textAlign: "right" }}>Order</th>
              </tr>
            </thead>
            {[...groups.entries()].map(([cat, list]) => (
              <tbody key={cat}>
                <tr><td colSpan={4} style={{ ...cell, fontWeight: 600, background: "#fafafa" }}>{cat}</td></tr>
                {list.map((i) => (
                  <tr key={i.id}>
                    <td style={cell}>{i.name}</td>
                    <td style={{ ...cell, textAlign: "right" }}>{qty(onHand.get(i.id) ?? 0)} {i.unit}</td>
                    <td style={{ ...cell, textAlign: "right", color: "#666" }}>{i.par_level !== null ? qty(i.par_level) : ""}</td>
                    <td style={{ ...cell, textAlign: "right" }}>
                      <input
                        style={{ ...input, width: 90, textAlign: "right" }}
                        name={`q_${i.id}`}
                        inputMode="decimal"
                        defaultValue={ordered.get(i.id) ? String(ordered.get(i.id)) : ""}
                        disabled={locked}
                        aria-label={`Order ${i.name}`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
          {!locked ? (
            <>
              <label style={{ display: "grid", gap: 4, maxWidth: 520, marginLeft: "auto" }}>
                Note for the commissary
                <input style={input} name="note" defaultValue={order?.note ?? ""} placeholder="e.g. event tomorrow, extra croissants" />
              </label>
              <div style={formActions}>
                <button style={button}>{order ? "Update order" : "Send order"}</button>
              </div>
            </>
          ) : null}
        </form>
      </main>
    );
  }

  // Commissary view: every outlet's order for the date, totals against stock, and dispatch.
  if (!commissary) return <main>{header}<p>No commissary is set up for this company.</p></main>;
  const [{ data: orders, error }, { stock }] = await Promise.all([
    supabase
      .from("outlet_orders")
      .select("id, location_id, delivery_date, status, note, updated_at, outlet_order_lines(item_id, qty)")
      .eq("organization_id", org.id)
      .eq("delivery_date", date)
      .returns<Order[]>(),
    stockAt(supabase, commissary.id),
  ]);
  if (error) throw new Error(error.message);
  const place = new Map(locations.map((l) => [l.id, l.name]));
  const onHand = new Map(stock.map((s) => [s.item_id, Number(s.qty)]));
  const open = (orders ?? []).filter((o) => o.status === "open");
  const totals = new Map<string, number>();
  for (const o of open) for (const l of o.outlet_order_lines) totals.set(l.item_id, (totals.get(l.item_id) ?? 0) + Number(l.qty));
  const totalRows = [...totals.entries()].sort((a, b) => (byId.get(a[0])?.name ?? "").localeCompare(byId.get(b[0])?.name ?? ""));
  const missingOutlets = outlets.filter((o) => !(orders ?? []).some((x) => x.location_id === o.id));

  return (
    <main>
      {header}
      <form action="/orders" style={{ ...row, marginBottom: 16 }}>
        <input type="hidden" name="view" value="fill" />
        <label style={{ display: "grid", gap: 4 }}>
          Delivery date
          <input style={input} type="date" name="date" defaultValue={date} min={today} />
        </label>
        <button style={button}>Show</button>
      </form>
      <h2>To make and send for {longDate(date)}</h2>
      {missingOutlets.length ? <p style={{ color: "#b45309" }}>No order yet from: {missingOutlets.map((o) => o.name).join(", ")}.</p> : null}
      <table style={table}>
        <thead>
          <tr>
            <th style={cell}>Item</th>
            <th style={{ ...cell, textAlign: "right" }}>Ordered (open orders)</th>
            <th style={{ ...cell, textAlign: "right" }}>In the commissary</th>
            <th style={{ ...cell, textAlign: "right" }}>Still to make</th>
          </tr>
        </thead>
        <tbody>
          {totalRows.map(([id, n]) => {
            const have = onHand.get(id) ?? 0;
            const gap = Math.max(0, n - have);
            return (
              <tr key={id}>
                <td style={cell}>{byId.get(id)?.name ?? "Unknown item"}</td>
                <td style={{ ...cell, textAlign: "right" }}>{qty(n)} {byId.get(id)?.unit}</td>
                <td style={{ ...cell, textAlign: "right" }}>{qty(have)}</td>
                <td style={{ ...cell, textAlign: "right" }}>{gap ? <Badge tone="warn">{qty(gap)}</Badge> : <Badge tone="ok">Enough</Badge>}</td>
              </tr>
            );
          })}
          {totalRows.length === 0 ? <tr><td style={cell} colSpan={4}>No open orders for this date.</td></tr> : null}
        </tbody>
      </table>

      {(orders ?? []).map((o) => {
        const short = o.outlet_order_lines.some((l) => (onHand.get(l.item_id) ?? 0) < Number(l.qty));
        return (
          <section key={o.id} style={{ border: "1px solid #ddd", borderRadius: 8, padding: 12, marginBottom: 16 }}>
            <p style={{ margin: 0 }}>
              <strong>{place.get(o.location_id)}</strong>{" "}
              <Badge tone={o.status === "dispatched" ? "ok" : "info"}>{o.status === "dispatched" ? "Dispatched" : "To send"}</Badge>
              {o.note ? ` · ${o.note}` : ""}
            </p>
            <table style={table}>
              <thead>
                <tr>
                  <th style={cell}>Item</th>
                  <th style={{ ...cell, textAlign: "right" }}>Ordered</th>
                </tr>
              </thead>
              <tbody>
                {o.outlet_order_lines.map((l) => (
                  <tr key={l.item_id}>
                    <td style={cell}>{byId.get(l.item_id)?.name ?? "Unknown item"}</td>
                    <td style={{ ...cell, textAlign: "right" }}>{qty(l.qty)} {byId.get(l.item_id)?.unit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {o.status === "open" ? (
              <form action={dispatchOrder} style={{ ...formActions, marginTop: -12 }}>
                <input type="hidden" name="order" value={o.id} />
                <input type="hidden" name="from" value={commissary.id} />
                <input type="hidden" name="date" value={date} />
                {short ? <span style={{ color: "#b45309" }}>Not enough in the commissary yet. Record production first.</span> : null}
                <button style={button} disabled={short}>Dispatch this order</button>
              </form>
            ) : null}
          </section>
        );
      })}
    </main>
  );
}
