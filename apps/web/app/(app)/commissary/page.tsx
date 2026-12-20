import { revalidatePath } from "next/cache";
import { back, centavos, num, orgContext, peso, qty, text } from "../../../lib/org";
import { expiryLabel, friendly, stockAt } from "../../../lib/stock";
import { Badge, button, cell, field, Flash, formActions, formBox, input, lastRow, row, table } from "../../ui";

export const dynamic = "force-dynamic";
const PATH = "/commissary";

function required(n: number | null, label: string): number {
  if (n === null || n <= 0) back(PATH, "error", `${label} must be more than zero.`);
  return n;
}

async function receive(form: FormData) {
  "use server";
  const { supabase } = await orgContext();
  let quantity: number, cost: number | null;
  try {
    quantity = required(num(form, "qty"), "Quantity");
    cost = centavos(form, "unit_cost");
  } catch (e) {
    back(PATH, "error", (e as Error).message);
  }
  const { error } = await supabase.rpc("receive_supplier_stock", {
    p_location: text(form, "location"),
    p_item: text(form, "item"),
    p_qty: quantity,
    p_unit_cost_centavos: cost ?? 0,
    p_expiry_date: text(form, "expiry") || null,
    p_note: text(form, "note") || null,
  });
  if (error) back(PATH, "error", friendly(error));
  revalidatePath(PATH);
  back(PATH, "ok", "Supplier delivery received.");
}

async function produce(form: FormData) {
  "use server";
  const { supabase } = await orgContext();
  const inputs: { item_id: string; qty: number }[] = [];
  let quantity: number;
  try {
    quantity = required(num(form, "qty"), "Quantity made");
    for (const i of [1, 2, 3]) {
      const item = text(form, `input_item_${i}`);
      const amount = num(form, `input_qty_${i}`);
      if (item && amount) inputs.push({ item_id: item, qty: amount });
    }
  } catch (e) {
    back(PATH, "error", (e as Error).message);
  }
  const { error } = await supabase.rpc("record_production", {
    p_location: text(form, "location"),
    p_output_item: text(form, "item"),
    p_qty: quantity,
    p_inputs: inputs,
  });
  if (error) back(PATH, "error", friendly(error));
  revalidatePath(PATH);
  back(PATH, "ok", "Production recorded.");
}

async function dispatch(form: FormData) {
  "use server";
  const { supabase } = await orgContext();
  const lines: { item_id: string; qty: number }[] = [];
  try {
    for (const i of [1, 2, 3, 4, 5]) {
      const item = text(form, `item_${i}`);
      const amount = num(form, `qty_${i}`);
      if (item && amount) lines.push({ item_id: item, qty: amount });
    }
  } catch (e) {
    back(PATH, "error", (e as Error).message);
  }
  if (lines.length === 0) back(PATH, "error", "Add at least one item and quantity to dispatch.");
  const { error } = await supabase.rpc("dispatch_transfer", {
    p_from: text(form, "location"),
    p_to: text(form, "to"),
    p_delivery_date: text(form, "delivery_date"),
    p_lines: lines,
    p_note: text(form, "note") || null,
  });
  if (error) back(PATH, "error", friendly(error));
  revalidatePath(PATH);
  revalidatePath("/deliveries");
  back(PATH, "ok", "Dispatched. The outlet can confirm it under Deliveries.");
}

export default async function CommissaryPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { supabase, locations, items } = await orgContext();
  const { error, ok } = await searchParams;
  const commissary = locations.find((l) => l.type === "commissary");
  if (!commissary) return <main><h1>Commissary</h1><p>No commissary is set up for this company.</p></main>;

  const outlets = locations.filter((l) => l.type === "outlet");
  const { stock, batches } = await stockAt(supabase, commissary.id);
  const name = new Map(items.map((i) => [i.id, i]));
  const onHand = new Map(stock.map((s) => [s.item_id, Number(s.qty)]));
  const below = items.filter((i) => i.par_level !== null && (onHand.get(i.id) ?? 0) < Number(i.par_level));
  const watch = batches.filter((b) => b.status === "expired" || b.status === "expires_today" || b.status === "expires_tomorrow");
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });

  const itemOptions = (filter?: (i: (typeof items)[number]) => boolean) =>
    items.filter(filter ?? (() => true)).map((i) => (
      <option key={i.id} value={i.id}>
        {i.name} ({i.unit})
      </option>
    ));

  return (
    <main>
      <h1>{commissary.name}</h1>
      <Flash error={error} ok={ok} />

      {below.length > 0 ? (
        <p>
          <Badge tone="warn">Below par</Badge> {below.map((i) => `${i.name} (${qty(onHand.get(i.id) ?? 0)} of ${qty(i.par_level)})`).join(", ")}
        </p>
      ) : null}

      <h2>Stock on hand</h2>
      <table style={table}>
        <thead>
          <tr>
            {["Item", "On hand", "Next expiry", "Value"].map((h) => (
              <th key={h} style={cell}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {stock.map((s) => (
            <tr key={s.item_id}>
              <td style={cell}>{name.get(s.item_id)?.name ?? "Unknown item"}</td>
              <td style={cell}>{qty(s.qty)} {name.get(s.item_id)?.unit}</td>
              <td style={cell}>{s.next_expiry ?? "None"}</td>
              <td style={cell}>{peso(Number(s.value_centavos))}</td>
            </tr>
          ))}
          {stock.length === 0 ? (
            <tr><td style={cell} colSpan={4}>No stock yet. Receive a supplier delivery below.</td></tr>
          ) : null}
        </tbody>
      </table>

      {watch.length > 0 ? (
        <>
          <h2>Expiring soon</h2>
          <table style={table}>
            <tbody>
              {watch.map((b) => (
                <tr key={b.batch_id}>
                  <td style={cell}>{name.get(b.item_id)?.name}</td>
                  <td style={cell}>{qty(b.qty_remaining)}</td>
                  <td style={cell}>Made {b.made_date}</td>
                  <td style={cell}><Badge tone={expiryLabel[b.status].tone}>{expiryLabel[b.status].text}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}

      <h2>Receive a supplier delivery</h2>
      <form action={receive} style={formBox}>
        <input type="hidden" name="location" value={commissary.id} />
        <div style={lastRow}>
        <label style={field}>Item<select style={input} name="item" required>{itemOptions((i) => i.type !== "menu")}</select></label>
        <label style={field}>Quantity<input style={input} name="qty" inputMode="decimal" size={6} required /></label>
        <label style={field}>Unit cost (PHP)<input style={input} name="unit_cost" inputMode="decimal" size={7} /></label>
        <label style={field}>Use by<input style={input} name="expiry" type="date" /></label>
        <label style={field}>Note<input style={input} name="note" placeholder="Supplier, invoice no." /></label>
        </div>
        <div style={formActions}><button style={button}>Receive</button></div>
      </form>

      <h2>Record production</h2>
      <form action={produce} style={formBox}>
        <input type="hidden" name="location" value={commissary.id} />
        <div style={row}>
          <label style={field}>Made<select style={input} name="item" required>{itemOptions((i) => i.type === "finished" || i.type === "menu")}</select></label>
          <label style={field}>Quantity made<input style={input} name="qty" inputMode="decimal" size={6} required /></label>
        </div>
        <p style={{ margin: "4px 0" }}>Ingredients used (taken from the lots that expire first):</p>
        {[1, 2, 3].map((i) => (
          <div key={i} style={row}>
            <select style={input} name={`input_item_${i}`} defaultValue="">
              <option value="">(none)</option>
              {itemOptions((it) => it.type === "raw" || it.type === "packaging" || it.type === "finished")}
            </select>
            <input style={input} name={`input_qty_${i}`} inputMode="decimal" size={6} placeholder="Qty" />
          </div>
        ))}
        <div style={formActions}><button style={button}>Record production</button></div>
      </form>

      <h2>Dispatch to an outlet</h2>
      {outlets.length === 0 ? (
        <p>Add an outlet first.</p>
      ) : (
        <form action={dispatch} style={formBox}>
          <input type="hidden" name="location" value={commissary.id} />
          <div style={row}>
            <label style={field}>To<select style={input} name="to" required>{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
            <label style={field}>Delivery date<input style={input} name="delivery_date" type="date" defaultValue={today} required /></label>
            <label style={field}>Note<input style={input} name="note" /></label>
          </div>
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} style={row}>
              <select style={input} name={`item_${i}`} defaultValue="">
                <option value="">(none)</option>
                {itemOptions()}
              </select>
              <input style={input} name={`qty_${i}`} inputMode="decimal" size={6} placeholder="Qty" />
            </div>
          ))}
          <div style={formActions}><button style={button}>Dispatch</button></div>
        </form>
      )}
    </main>
  );
}
