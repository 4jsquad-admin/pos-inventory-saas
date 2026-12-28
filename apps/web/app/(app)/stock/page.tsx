import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { num, orgContext, peso, qty, text } from "../../../lib/org";
import { expiryLabel, friendly, stockAt } from "../../../lib/stock";
import { actionCell, actions, Badge, button, cell, Flash, input, row, table } from "../../ui";

export const dynamic = "force-dynamic";

async function waste(form: FormData) {
  "use server";
  const { supabase } = await orgContext();
  const path = `/stock?location=${encodeURIComponent(text(form, "location"))}`;
  const go = (kind: "error" | "ok", message: string): never =>
    redirect(`${path}&${kind}=${encodeURIComponent(message)}`);
  let amount: number | null = null;
  try {
    amount = num(form, "qty");
  } catch (e) {
    go("error", (e as Error).message);
  }
  if (!amount || amount <= 0) go("error", "Enter how many to write off.");
  const { error } = await supabase.rpc("record_batch_waste", {
    p_batch: text(form, "batch"),
    p_qty: amount,
    p_reason: text(form, "reason"),
  });
  if (error) go("error", friendly(error));
  revalidatePath("/stock");
  go("ok", "Waste recorded.");
}

export default async function StockPage({
  searchParams,
}: {
  searchParams: Promise<{ location?: string; error?: string; ok?: string }>;
}) {
  const { supabase, locations, items } = await orgContext();
  const params = await searchParams;
  const location = locations.find((l) => l.id === params.location) ?? locations.find((l) => l.type === "outlet") ?? locations[0];
  if (!location) return <main><h1>Stock</h1><p>No locations yet.</p></main>;

  const { stock, batches } = await stockAt(supabase, location.id);
  const item = new Map(items.map((i) => [i.id, i]));

  return (
    <main>
      <h1>Stock</h1>
      <p style={row}>
        {locations.map((l) =>
          l.id === location.id ? (
            <strong key={l.id}>{l.name}</strong>
          ) : (
            <Link key={l.id} href={`/stock?location=${l.id}`}>{l.name}</Link>
          ),
        )}
      </p>
      <Flash error={params.error} ok={params.ok} />

      <h2>On hand at {location.name}</h2>
      <table style={table}>
        <thead>
          <tr>{["Item", "On hand", "Next expiry", "Value"].map((h) => <th key={h} style={cell}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {stock.map((s) => (
            <tr key={s.item_id}>
              <td style={cell}>{item.get(s.item_id)?.name}</td>
              <td style={cell}>{qty(s.qty)} {item.get(s.item_id)?.unit}</td>
              <td style={cell}>{s.next_expiry ?? "None"}</td>
              <td style={cell}>{peso(Number(s.value_centavos))}</td>
            </tr>
          ))}
          {stock.length === 0 ? <tr><td style={cell} colSpan={4}>Nothing in stock here.</td></tr> : null}
        </tbody>
      </table>

      <h2>Batches</h2>
      <table style={table}>
        <thead>
          <tr>{["Item", "Left", "Made", "Use by", "Status", "Write off"].map((h) => <th key={h} style={cell}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {batches.map((b) => (
            <tr key={b.batch_id}>
              <td style={cell}>{item.get(b.item_id)?.name}</td>
              <td style={cell}>{qty(b.qty_remaining)}</td>
              <td style={cell}>{b.made_date}</td>
              <td style={cell}>{b.expiry_date ?? ""}</td>
              <td style={cell}><Badge tone={expiryLabel[b.status].tone}>{expiryLabel[b.status].text}</Badge></td>
              <td style={actionCell}>
                <form action={waste} style={actions}>
                  <input type="hidden" name="location" value={location.id} />
                  <input type="hidden" name="batch" value={b.batch_id} />
                  <input style={input} name="qty" inputMode="decimal" size={4} defaultValue={b.status === "expired" ? String(b.qty_remaining) : ""} />
                  <select style={input} name="reason" defaultValue={b.status === "expired" ? "Expired" : "Unsold at close"}>
                    <option>Expired</option>
                    <option>Unsold at close</option>
                    <option>Damaged</option>
                    <option>Staff meal</option>
                    <option>Quality issue</option>
                  </select>
                  <button style={button}>Write off</button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
