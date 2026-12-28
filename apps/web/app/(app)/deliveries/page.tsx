import { revalidatePath } from "next/cache";
import { back, num, orgContext, peso, qty, text } from "../../../lib/org";
import { friendly } from "../../../lib/stock";
import { Badge, button, cell, Flash, input, table, tableActions } from "../../ui";

export const dynamic = "force-dynamic";
const PATH = "/deliveries";

interface Transfer {
  id: string;
  from_location_id: string;
  to_location_id: string;
  status: "sent" | "received" | "disputed" | "cancelled" | "draft";
  delivery_date: string;
  note: string | null;
  resolution: "returned" | "written_off" | null;
  resolution_note: string | null;
  transfer_lines: { id: string; item_id: string; qty_sent: number; qty_received: number | null; unit_cost_centavos: number }[];
}

async function receive(form: FormData) {
  "use server";
  const { supabase } = await orgContext();
  const transferId = text(form, "transfer");
  const received: { line_id: string; qty_received: number }[] = [];
  try {
    for (const [key] of form.entries()) {
      if (!key.startsWith("line_")) continue;
      const got = num(form, key);
      if (got === null) back(PATH, "error", "Enter how many arrived for every line (0 if none).");
      received.push({ line_id: key.slice(5), qty_received: got });
    }
  } catch (e) {
    back(PATH, "error", (e as Error).message);
  }
  const { data, error } = await supabase.rpc("receive_transfer", { p_transfer: transferId, p_received: received });
  if (error) back(PATH, "error", friendly(error));
  revalidatePath(PATH);
  revalidatePath("/stock");
  back(
    PATH,
    "ok",
    data === "disputed"
      ? "Received. Some items were short, so the commissary has been flagged to check."
      : "Received in full. The stock is now at the outlet.",
  );
}

async function resolve(form: FormData) {
  "use server";
  const { supabase } = await orgContext();
  const { error } = await supabase.rpc("resolve_short_delivery", {
    p_transfer: text(form, "transfer"),
    p_resolution: text(form, "resolution"),
    p_note: text(form, "note"),
  });
  if (error) back(PATH, "error", friendly(error));
  revalidatePath(PATH);
  revalidatePath("/commissary");
  back(
    PATH,
    "ok",
    text(form, "resolution") === "returned" ? "Resolved. The missing items are back in the commissary's stock." : "Resolved. The missing items were written off.",
  );
}

const tone = { sent: "info", received: "ok", disputed: "bad", cancelled: "warn", draft: "warn" } as const;
const label = { sent: "On the way", received: "Received", disputed: "Short, to check", cancelled: "Cancelled", draft: "Draft" } as const;

export default async function DeliveriesPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { supabase, org, locations, items, role } = await orgContext();
  const canResolve = ["owner", "admin", "commissary_manager"].includes(role);
  const { error, ok } = await searchParams;
  const { data: transfers, error: loadError } = await supabase
    .from("transfers")
    .select("id, from_location_id, to_location_id, status, delivery_date, note, resolution, resolution_note, transfer_lines(id, item_id, qty_sent, qty_received, unit_cost_centavos)")
    .eq("organization_id", org.id)
    .order("delivery_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(30)
    .returns<Transfer[]>();
  if (loadError) throw new Error(loadError.message);

  const place = new Map(locations.map((l) => [l.id, l.name]));
  const item = new Map(items.map((i) => [i.id, i]));

  return (
    <main>
      <h1>Deliveries</h1>
      <Flash error={error} ok={ok} />
      {(transfers ?? []).length === 0 ? <p>No deliveries yet. Dispatch from the Commissary page.</p> : null}
      {(transfers ?? []).map((t) => (
        <section key={t.id} style={{ border: "1px solid #ddd", borderRadius: 8, padding: 12, marginBottom: 16 }}>
          <p style={{ margin: 0 }}>
            <strong>{t.delivery_date}</strong>: {place.get(t.from_location_id)} to {place.get(t.to_location_id)}{" "}
            <Badge tone={tone[t.status]}>{label[t.status]}</Badge>
            {t.note ? ` · ${t.note}` : ""}
          </p>
          <form action={receive}>
            <input type="hidden" name="transfer" value={t.id} />
            <table style={table}>
              <thead>
                <tr>
                  {["Item", "Sent", t.status === "sent" ? "Arrived" : "Received"].map((h) => (
                    <th key={h} style={cell}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {t.transfer_lines.map((l) => (
                  <tr key={l.id}>
                    <td style={cell}>{item.get(l.item_id)?.name ?? "Unknown item"}</td>
                    <td style={cell}>{qty(l.qty_sent)} {item.get(l.item_id)?.unit}</td>
                    <td style={cell}>
                      {t.status === "sent" ? (
                        <input style={input} name={`line_${l.id}`} defaultValue={String(l.qty_sent)} inputMode="decimal" size={6} />
                      ) : (
                        <span style={{ color: l.qty_received !== null && Number(l.qty_received) < Number(l.qty_sent) ? "#b00020" : undefined }}>
                          {qty(l.qty_received)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {t.status === "sent" ? <div style={tableActions}><button style={button}>Confirm what arrived</button></div> : null}
          </form>
          {t.resolution ? (
            <p style={{ margin: "-12px 0 0", color: "#555" }}>
              Short items {t.resolution === "returned" ? "were never loaded and went back into the commissary's stock" : "were written off"}
              {t.resolution_note ? `: ${t.resolution_note}` : "."}
            </p>
          ) : null}
          {t.status === "disputed" ? (
            canResolve ? (
              <form action={resolve} style={{ borderTop: "1px solid #eee", paddingTop: 12 }}>
                <input type="hidden" name="transfer" value={t.id} />
                <p style={{ margin: "0 0 8px" }}>
                  <strong>What happened to the missing items?</strong>{" "}
                  <span style={{ color: "#666" }}>
                    Worth {peso(t.transfer_lines.reduce((sum, l) => sum + (Number(l.qty_sent) - Number(l.qty_received ?? l.qty_sent)) * Number(l.unit_cost_centavos), 0))} at cost.
                  </span>
                </p>
                <label style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }}>
                  <input type="radio" name="resolution" value="returned" required /> They were never loaded. Put them back in the commissary&apos;s stock.
                </label>
                <label style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 12 }}>
                  <input type="radio" name="resolution" value="written_off" /> They were lost or damaged. Write them off.
                </label>
                <div style={{ display: "flex", gap: 8, alignItems: "end", justifyContent: "flex-end", flexWrap: "wrap" }}>
                  <label style={{ display: "grid", gap: 4, flex: 1, minWidth: 260 }}>
                    Note
                    <input style={input} name="note" required placeholder="e.g. found 3 croissants left in the chiller" />
                  </label>
                  <button style={button}>Resolve</button>
                </div>
              </form>
            ) : (
              <p style={{ color: "#b45309", margin: 0 }}>Waiting for the commissary to check the missing items.</p>
            )
          ) : null}
        </section>
      ))}
    </main>
  );
}
