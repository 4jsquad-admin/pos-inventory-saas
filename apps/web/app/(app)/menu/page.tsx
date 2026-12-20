import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { centavos, num, orgContext, peso, text } from "../../../lib/org";
import { friendly } from "../../../lib/stock";
import { Badge, button, cell, Flash, input, row, table } from "../../ui";

export const dynamic = "force-dynamic";

interface PriceRow {
  item_id: string;
  price_centavos: number;
  price_floor_centavos: number;
  is_available: boolean;
}

interface RuleRow {
  id: string;
  name: string;
  location_id: string | null;
  item_id: string | null;
  category: string | null;
  trigger_kind: "hours_before_close" | "days_before_expiry";
  hours: number | null;
  days: number | null;
  from_time: string | null;
  percent: number;
  is_active: boolean;
}

const MANAGERS = ["owner", "admin", "outlet_manager"];

function goTo(location: string, kind: "error" | "ok", message: string): never {
  redirect(`/menu?location=${encodeURIComponent(location)}&${kind}=${encodeURIComponent(message)}`);
}

async function savePrice(form: FormData) {
  "use server";
  const { supabase, org } = await orgContext();
  const location = text(form, "location");
  let price: number | null = null;
  let floor: number | null = null;
  try {
    price = centavos(form, "price");
    floor = centavos(form, "floor") ?? 0;
  } catch (e) {
    goTo(location, "error", (e as Error).message);
  }
  if (price === null) {
    const { error } = await supabase.from("menu_prices").delete().match({ location_id: location, item_id: text(form, "item") });
    if (error) goTo(location, "error", friendly(error));
    revalidatePath("/menu");
    goTo(location, "ok", "Removed from this outlet's menu.");
  }
  if ((floor ?? 0) > price) goTo(location, "error", "The lowest price can't be more than the price.");
  const { error } = await supabase.from("menu_prices").upsert({
    organization_id: org.id,
    location_id: location,
    item_id: text(form, "item"),
    price_centavos: price,
    price_floor_centavos: floor ?? 0,
    is_available: form.get("available") === "on",
    updated_at: new Date().toISOString(),
  });
  if (error) goTo(location, "error", friendly(error));
  revalidatePath("/menu");
  revalidatePath("/pos");
  goTo(location, "ok", "Price saved.");
}

async function addRule(form: FormData) {
  "use server";
  const { supabase, org } = await orgContext();
  const location = text(form, "location");
  const target = text(form, "target");
  const kind = text(form, "kind");
  let amount: number | null = null;
  let percent: number | null = null;
  try {
    amount = num(form, "amount");
    percent = num(form, "percent");
  } catch (e) {
    goTo(location, "error", (e as Error).message);
  }
  if (!percent || percent < 1 || percent > 100) goTo(location, "error", "Discount must be 1 to 100 percent.");
  if (amount === null || amount < 0) goTo(location, "error", "Enter the hours or days.");
  const [targetKind, targetValue] = target.split(":", 2);
  const { error } = await supabase.from("discount_rules").insert({
    organization_id: org.id,
    location_id: text(form, "scope") === "all" ? null : location,
    name: text(form, "name") || "Near-expiry discount",
    item_id: targetKind === "item" ? targetValue : null,
    category: targetKind === "category" ? targetValue : null,
    trigger_kind: kind,
    hours: kind === "hours_before_close" ? amount : null,
    days: kind === "days_before_expiry" ? Math.round(amount) : null,
    from_time: kind === "days_before_expiry" && text(form, "from") ? text(form, "from") : null,
    percent: Math.round(percent),
  });
  if (error) goTo(location, "error", friendly(error));
  revalidatePath("/menu");
  revalidatePath("/pos");
  goTo(location, "ok", "Discount rule added.");
}

async function toggleRule(form: FormData) {
  "use server";
  const { supabase } = await orgContext();
  const location = text(form, "location");
  const { error } = await supabase
    .from("discount_rules")
    .update({ is_active: text(form, "active") === "true" })
    .eq("id", text(form, "rule"));
  if (error) goTo(location, "error", friendly(error));
  revalidatePath("/menu");
  revalidatePath("/pos");
  goTo(location, "ok", "Discount rule updated.");
}

function describe(rule: RuleRow): string {
  if (rule.trigger_kind === "hours_before_close") return `${Number(rule.hours)} h before closing on the last day`;
  const days = rule.days === 0 ? "On the last day" : `From ${rule.days} day${rule.days === 1 ? "" : "s"} before the last day`;
  return rule.from_time ? `${days}, from ${rule.from_time.slice(0, 5)}` : days;
}

export default async function MenuPage({
  searchParams,
}: {
  searchParams: Promise<{ location?: string; error?: string; ok?: string }>;
}) {
  const { supabase, locations, items, role } = await orgContext();
  const params = await searchParams;
  const outlets = locations.filter((l) => l.type === "outlet");
  const outlet = outlets.find((l) => l.id === params.location) ?? outlets[0];
  if (!outlet) return <main><h1>Menu</h1><p>Add an outlet first.</p></main>;
  const canEdit = MANAGERS.includes(role);

  const [{ data: prices, error: e1 }, { data: rules, error: e2 }] = await Promise.all([
    supabase.from("menu_prices").select("item_id, price_centavos, price_floor_centavos, is_available").eq("location_id", outlet.id).returns<PriceRow[]>(),
    supabase
      .from("discount_rules")
      .select("id, name, location_id, item_id, category, trigger_kind, hours, days, from_time, percent, is_active")
      .or(`location_id.is.null,location_id.eq.${outlet.id}`)
      .order("created_at")
      .returns<RuleRow[]>(),
  ]);
  if (e1 || e2) throw new Error((e1 ?? e2)!.message);

  const price = new Map((prices ?? []).map((p) => [p.item_id, p]));
  const sellable = items.filter((i) => i.type === "finished" || i.type === "menu");
  const itemName = new Map(items.map((i) => [i.id, i.name]));
  const categories = [...new Set(sellable.map((i) => i.category).filter((c): c is string => !!c))].sort();

  return (
    <main>
      <h1>Menu and discounts</h1>
      <p style={row}>
        {outlets.map((l) =>
          l.id === outlet.id ? <strong key={l.id}>{l.name}</strong> : <Link key={l.id} href={`/menu?location=${l.id}`}>{l.name}</Link>,
        )}
      </p>
      <Flash error={params.error} ok={params.ok} />

      <h2>Prices at {outlet.name}</h2>
      <p style={{ color: "#555" }}>
        The lowest price is a floor: discounts never go below it. Leave the price blank and save to take an item off this outlet's menu.
      </p>
      <table style={table}>
        <thead>
          <tr>{["Item", "Cost", "Price (PHP)", "Lowest price (PHP)", "Available", ""].map((h) => <th key={h} style={cell}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {sellable.map((i) => {
            const p = price.get(i.id);
            const formId = `price-${i.id}`;
            return (
              <tr key={i.id}>
                <td style={cell}>{i.name} <span style={{ color: "#888", fontSize: 13 }}>{i.category}</span></td>
                <td style={cell}>{peso(i.cost_centavos)}</td>
                <td style={cell}>
                  <input form={formId} style={input} name="price" inputMode="decimal" size={7} defaultValue={p ? String(p.price_centavos / 100) : ""} disabled={!canEdit} />
                </td>
                <td style={cell}>
                  <input form={formId} style={input} name="floor" inputMode="decimal" size={7} defaultValue={p && p.price_floor_centavos ? String(p.price_floor_centavos / 100) : ""} disabled={!canEdit} />
                </td>
                <td style={cell}>
                  <input form={formId} type="checkbox" name="available" defaultChecked={p ? p.is_available : true} disabled={!canEdit} />
                </td>
                <td style={cell}>
                  {canEdit ? (
                    <form id={formId} action={savePrice}>
                      <input type="hidden" name="location" value={outlet.id} />
                      <input type="hidden" name="item" value={i.id} />
                      <button style={button}>Save</button>
                    </form>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h2>Near-expiry discount rules</h2>
      <p style={{ color: "#555" }}>
        When more than one rule fits, the till uses the biggest discount. Expired stock is never sold.
      </p>
      <table style={table}>
        <thead>
          <tr>{["Rule", "Applies to", "When", "Discount", "Where", "Status", ""].map((h) => <th key={h} style={cell}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {(rules ?? []).map((r) => (
            <tr key={r.id}>
              <td style={cell}>{r.name}</td>
              <td style={cell}>{r.item_id ? itemName.get(r.item_id) : `All ${r.category}`}</td>
              <td style={cell}>{describe(r)}</td>
              <td style={cell}>{r.percent}% off</td>
              <td style={cell}>{r.location_id ? outlet.name : "All outlets"}</td>
              <td style={cell}>{r.is_active ? <Badge tone="ok">On</Badge> : <Badge tone="info">Off</Badge>}</td>
              <td style={cell}>
                {canEdit ? (
                  <form action={toggleRule}>
                    <input type="hidden" name="location" value={outlet.id} />
                    <input type="hidden" name="rule" value={r.id} />
                    <input type="hidden" name="active" value={String(!r.is_active)} />
                    <button style={{ ...button, background: r.is_active ? "#666" : "#1f4fd1" }}>{r.is_active ? "Turn off" : "Turn on"}</button>
                  </form>
                ) : null}
              </td>
            </tr>
          ))}
          {(rules ?? []).length === 0 ? <tr><td style={cell} colSpan={7}>No discount rules yet.</td></tr> : null}
        </tbody>
      </table>

      {canEdit ? (
        <>
          <h3>Add a rule</h3>
          <form action={addRule} style={row}>
            <input type="hidden" name="location" value={outlet.id} />
            <label style={{ display: "grid", gap: 4 }}>
              Name
              <input style={input} name="name" placeholder="Pastries before closing" />
            </label>
            <label style={{ display: "grid", gap: 4 }}>
              Applies to
              <select style={input} name="target" required>
                {categories.map((c) => <option key={c} value={`category:${c}`}>All {c}</option>)}
                {sellable.map((i) => <option key={i.id} value={`item:${i.id}`}>{i.name}</option>)}
              </select>
            </label>
            <label style={{ display: "grid", gap: 4 }}>
              When
              <select style={input} name="kind">
                <option value="hours_before_close">Hours before closing, on the last day</option>
                <option value="days_before_expiry">Days before the last day</option>
              </select>
            </label>
            <label style={{ display: "grid", gap: 4 }}>
              Hours or days
              <input style={input} name="amount" inputMode="decimal" size={4} required defaultValue="2" />
            </label>
            <label style={{ display: "grid", gap: 4 }}>
              Starting at (days rule)
              <input style={input} name="from" type="time" />
            </label>
            <label style={{ display: "grid", gap: 4 }}>
              Percent off
              <input style={input} name="percent" inputMode="numeric" size={4} required defaultValue="30" />
            </label>
            <label style={{ display: "grid", gap: 4 }}>
              Where
              <select style={input} name="scope">
                <option value="here">{outlet.name} only</option>
                <option value="all">All outlets</option>
              </select>
            </label>
            <button style={button}>Add rule</button>
          </form>
        </>
      ) : null}
    </main>
  );
}
