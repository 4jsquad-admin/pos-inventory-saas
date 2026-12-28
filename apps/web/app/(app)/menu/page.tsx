import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { centavos, num, orgContext, peso, text } from "../../../lib/org";
import { friendly } from "../../../lib/stock";
import { actionCell, actions, Badge, button, cell, Flash, formActions, formBox, input, ListFilter, Pager, paginate, row, table, tableActions, withQuery } from "../../ui";
import { tagLabel, type MenuTag } from "../pos/types";
import { Modal } from "../../Modal";

export const dynamic = "force-dynamic";

interface PriceRow {
  item_id: string;
  variant: string;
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

// Back to the same outlet, search and page after a change.
function goTo(form: FormData, kind: "error" | "ok", message: string, anchor = ""): never {
  const keep = (k: string) => text(form, k) || undefined;
  // After an error, reopen the rule popup it came from so the fix is one step away.
  const modal = kind === "error" ? text(form, "modal") : "";
  redirect(
    withQuery("/menu", {
      location: keep("location"),
      q: keep("q"),
      category: keep("category"),
      page: keep("page"),
      edit: modal.startsWith("edit:") ? modal.slice(5) : undefined,
      add: modal === "add" ? "1" : undefined,
      at: anchor || undefined,
      [kind]: message,
    }),
  );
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
    goTo(form, "error", (e as Error).message);
  }
  const item = text(form, "item");
  const was = form.has("was") ? text(form, "was") : null;
  const variant = text(form, "variant");
  if (price === null) {
    if (was === null) goTo(form, "error", "Enter a price.");
    const { error } = await supabase.from("menu_prices").delete().match({ location_id: location, item_id: item, variant: was });
    if (error) goTo(form, "error", friendly(error));
    revalidatePath("/menu");
    revalidatePath("/pos");
    goTo(form, "ok", "Removed from this outlet's menu.");
  }
  if ((floor ?? 0) > price) goTo(form, "error", "The lowest price can't be more than the price.");
  if (was !== null && was !== variant) {
    const { error } = await supabase.from("menu_prices").delete().match({ location_id: location, item_id: item, variant: was });
    if (error) goTo(form, "error", friendly(error));
  }
  const { error } = await supabase.from("menu_prices").upsert({
    organization_id: org.id,
    location_id: location,
    item_id: item,
    variant,
    price_centavos: price,
    price_floor_centavos: floor ?? 0,
    is_available: form.get("available") === "on",
    updated_at: new Date().toISOString(),
  });
  if (error) goTo(form, "error", friendly(error));
  revalidatePath("/menu");
  revalidatePath("/pos");
  goTo(form, "ok", "Price saved.");
}

async function saveTags(form: FormData) {
  "use server";
  const { supabase } = await orgContext();
  const location = text(form, "location");
  const tags = (Object.keys(tagLabel) as MenuTag[]).filter((t) => form.get(t) === "on");
  const { error } = await supabase.from("items").update({ tags }).eq("id", text(form, "item"));
  if (error) goTo(form, "error", friendly(error));
  revalidatePath("/menu");
  revalidatePath("/pos");
  goTo(form, "ok", "Badges saved.");
}

// Adds a rule, or saves changes to one when the form carries its id.
async function saveRule(form: FormData) {
  "use server";
  const { supabase, org } = await orgContext();
  const location = text(form, "location");
  const target = text(form, "target");
  const kind = text(form, "kind");
  const id = text(form, "rule");
  let amount: number | null = null;
  let percent: number | null = null;
  try {
    amount = num(form, "amount");
    percent = num(form, "percent");
  } catch (e) {
    goTo(form, "error", (e as Error).message, "rules");
  }
  if (kind !== "hours_before_close" && kind !== "days_before_expiry") goTo(form, "error", "Choose when the rule starts.", "rules");
  if (!percent || percent < 1 || percent > 100) goTo(form, "error", "Discount must be 1 to 100 percent.", "rules");
  if (amount === null || amount < 0) goTo(form, "error", "Enter the hours or days.", "rules");
  if (kind === "hours_before_close" && (amount <= 0 || amount > 24)) goTo(form, "error", "Hours before closing must be more than 0 and at most 24.", "rules");
  if (kind === "days_before_expiry" && !Number.isInteger(amount)) goTo(form, "error", "Days must be a whole number (0 means the last day).", "rules");
  const [targetKind, targetValue] = target.split(":", 2);
  if (!targetValue || (targetKind !== "item" && targetKind !== "category")) goTo(form, "error", "Choose what the rule applies to.", "rules");
  const values = {
    location_id: text(form, "scope") === "all" ? null : location,
    name: text(form, "name") || "Near-expiry discount",
    item_id: targetKind === "item" ? targetValue : null,
    category: targetKind === "category" ? targetValue : null,
    trigger_kind: kind,
    hours: kind === "hours_before_close" ? amount : null,
    days: kind === "days_before_expiry" ? amount : null,
    from_time: kind === "days_before_expiry" && text(form, "from") ? text(form, "from") : null,
    percent: Math.round(percent),
  };
  const { error } = id
    ? await supabase.from("discount_rules").update(values).eq("id", id)
    : await supabase.from("discount_rules").insert({ organization_id: org.id, ...values });
  if (error) goTo(form, "error", friendly(error), "rules");
  revalidatePath("/menu");
  revalidatePath("/pos");
  goTo(form, "ok", id ? "Discount rule saved. The till uses it from the next order." : "Discount rule added.", "rules");
}

async function deleteRule(form: FormData) {
  "use server";
  const { supabase } = await orgContext();
  const { error } = await supabase.from("discount_rules").delete().eq("id", text(form, "rule"));
  // Past sales keep a link to the rule that priced them, so a used rule can only be turned off.
  if (error?.code === "23503") goTo(form, "error", "This rule was already used in sales, so it can't be deleted. Turn it off instead.", "rules");
  if (error) goTo(form, "error", friendly(error), "rules");
  revalidatePath("/menu");
  revalidatePath("/pos");
  goTo(form, "ok", "Discount rule deleted.", "rules");
}

async function toggleRule(form: FormData) {
  "use server";
  const { supabase } = await orgContext();
  const location = text(form, "location");
  const { error } = await supabase
    .from("discount_rules")
    .update({ is_active: text(form, "active") === "true" })
    .eq("id", text(form, "rule"));
  if (error) goTo(form, "error", friendly(error), "rules");
  revalidatePath("/menu");
  revalidatePath("/pos");
  goTo(form, "ok", "Discount rule updated.", "rules");
}

function describe(rule: RuleRow): string {
  if (rule.trigger_kind === "hours_before_close") return `${Number(rule.hours)} h before closing on the last day`;
  const days = rule.days === 0 ? "On the last day" : `From ${rule.days} day${rule.days === 1 ? "" : "s"} before the last day`;
  if (!rule.from_time) return days;
  const [h = 0, m = 0] = rule.from_time.split(":").map(Number);
  return `${days}, from ${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
}

export default async function MenuPage({
  searchParams,
}: {
  searchParams: Promise<{ location?: string; error?: string; ok?: string; q?: string; category?: string; page?: string; edit?: string; add?: string }>;
}) {
  const { supabase, locations, items, role } = await orgContext();
  const params = await searchParams;
  const outlets = locations.filter((l) => l.type === "outlet");
  const outlet = outlets.find((l) => l.id === params.location) ?? outlets[0];
  if (!outlet) return <main><h1>Menu</h1><p>Add an outlet first.</p></main>;
  const canEdit = MANAGERS.includes(role);

  const [{ data: prices, error: e1 }, { data: rules, error: e2 }] = await Promise.all([
    supabase
      .from("menu_prices")
      .select("item_id, variant, price_centavos, price_floor_centavos, is_available")
      .eq("location_id", outlet.id)
      .order("price_centavos")
      .returns<PriceRow[]>(),
    supabase
      .from("discount_rules")
      .select("id, name, location_id, item_id, category, trigger_kind, hours, days, from_time, percent, is_active")
      .or(`location_id.is.null,location_id.eq.${outlet.id}`)
      .order("created_at")
      .order("name")
      .returns<RuleRow[]>(),
  ]);
  if (e1 || e2) throw new Error((e1 ?? e2)!.message);

  const pricesOf = new Map<string, PriceRow[]>();
  for (const p of prices ?? []) pricesOf.set(p.item_id, [...(pricesOf.get(p.item_id) ?? []), p]);
  const sellable = items
    .filter((i) => i.type === "finished" || i.type === "menu")
    .sort((a, b) => (a.category ?? "").localeCompare(b.category ?? "") || a.name.localeCompare(b.name));
  const itemName = new Map(items.map((i) => [i.id, i.name]));
  const categories = [...new Set(sellable.map((i) => i.category).filter((c): c is string => !!c))].sort();
  const term = (params.q ?? "").trim().toLowerCase();
  const filtered = sellable.filter(
    (i) => (!term || i.name.toLowerCase().includes(term)) && (!params.category || i.category === params.category),
  );
  const view = paginate(filtered, params.page, 20);
  const keepFields = (
    <>
      {params.q ? <input type="hidden" name="q" value={params.q} /> : null}
      {params.category ? <input type="hidden" name="category" value={params.category} /> : null}
      {view.page > 1 ? <input type="hidden" name="page" value={view.page} /> : null}
    </>
  );
  const pageHref = (page: number) => withQuery("/menu", { location: outlet.id, q: params.q, category: params.category, page });
  const tagKeys = Object.keys(tagLabel) as MenuTag[];
  const editing = canEdit && params.edit ? (rules ?? []).find((r) => r.id === params.edit) : undefined;
  const adding = canEdit && !editing && params.add === "1";
  const here = { location: outlet.id, q: params.q, category: params.category, page: view.page > 1 ? view.page : undefined };
  const ruleHref = (edit?: string) => withQuery("/menu", { ...here, edit, add: edit ? undefined : "1" });
  const closeHref = withQuery("/menu", here);
  const label = { display: "grid", gap: 4 } as const;
  const field = { ...input, width: "100%", boxSizing: "border-box" } as const;
  const ruleForm = (r?: RuleRow) => (
    <form action={saveRule} style={{ display: "grid", gap: 14 }} key={r?.id ?? "new"}>
      <input type="hidden" name="location" value={outlet.id} />
      <input type="hidden" name="modal" value={r ? `edit:${r.id}` : "add"} />
      {keepFields}
      {r ? <input type="hidden" name="rule" value={r.id} /> : null}
      <label style={label}>
        Name
        <input style={field} name="name" placeholder="Pastries before closing" defaultValue={r?.name ?? ""} />
      </label>
      <label style={label}>
        Applies to
        <select style={field} name="target" required defaultValue={r ? (r.item_id ? `item:${r.item_id}` : `category:${r.category}`) : undefined}>
          <optgroup label="Whole category">
            {categories.map((c) => <option key={c} value={`category:${c}`}>All {c}</option>)}
          </optgroup>
          <optgroup label="One item">
            {sellable.map((i) => <option key={i.id} value={`item:${i.id}`}>{i.name}</option>)}
          </optgroup>
        </select>
      </label>
      <label style={label}>
        Starts
        <select style={field} name="kind" defaultValue={r?.trigger_kind ?? "days_before_expiry"}>
          <option value="days_before_expiry">Days before the last day (0 = on the last day)</option>
          <option value="hours_before_close">Hours before closing, on the last day</option>
        </select>
      </label>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 12 }}>
        <label style={label}>
          Days or hours
          <input style={field} name="amount" inputMode="decimal" required defaultValue={r ? String(Number(r.trigger_kind === "hours_before_close" ? r.hours : r.days)) : "0"} />
        </label>
        <label style={label}>
          From this time
          <input style={field} name="from" type="time" defaultValue={r?.from_time?.slice(0, 5) ?? ""} />
        </label>
        <label style={label}>
          Percent off
          <input style={field} name="percent" inputMode="numeric" required defaultValue={r ? String(r.percent) : "20"} />
        </label>
      </div>
      <p style={{ margin: 0, color: "#555", fontSize: 14 }}>
        &quot;From this time&quot; is only for the days option. Leave it blank to start at opening.
      </p>
      <label style={label}>
        Where
        <select style={field} name="scope" defaultValue={r && !r.location_id ? "all" : "here"}>
          <option value="here">{outlet.name} only</option>
          <option value="all">All outlets</option>
        </select>
      </label>
      {r ? (
        <p style={{ margin: 0, color: "#555", fontSize: 14 }}>
          Changes apply from the next order. Sales already made keep the price they were sold at.
        </p>
      ) : null}
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 4 }}>
        {r ? (
          <button style={{ ...button, background: "#fff", color: "#b00020", border: "1px solid #b00020" }} formAction={deleteRule} formNoValidate>
            Delete
          </button>
        ) : null}
        <span style={{ flex: 1 }} />
        <Link href={closeHref} scroll={false} style={{ ...button, background: "#fff", color: "#111", border: "1px solid #bbb", textDecoration: "none" }}>
          Cancel
        </Link>
        <button style={button}>{r ? "Save changes" : "Add rule"}</button>
      </div>
    </form>
  );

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
        Give each size its own row (for example 16oz and 20oz); leave Size blank when there is one price. The lowest price is a
        floor that discounts never go below. Clear a price and save to take that size off this outlet&apos;s menu.
      </p>
      <ListFilter path="/menu" q={params.q} category={params.category} categories={categories} keep={{ location: outlet.id }} />
      <table style={table}>
        <thead>
          <tr>{["Item", "Badges", "Size", "Price (PHP)", "Lowest (PHP)", "On sale", ""].map((h) => <th key={h} style={cell}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {view.rows.flatMap((i) => {
            const rows: (PriceRow | null)[] = [...(pricesOf.get(i.id) ?? []), null];
            return rows.map((p, n) => {
              const formId = `price-${i.id}-${n}`;
              const isNew = p === null;
              if (isNew && n > 0) return null; // new sizes are added with the form below the table
              return (
                <tr key={formId} style={{ background: isNew && n > 0 ? "#fbfbfb" : undefined }}>
                  <td style={cell}>
                    {n === 0 ? (
                      <>
                        {i.name}
                        {i.is_addon ? " (add-on)" : ""} <span style={{ color: "#888", fontSize: 13 }}>{i.category}</span>
                      </>
                    ) : null}
                  </td>
                  <td style={cell}>
                    {n === 0 ? (
                      canEdit ? (
                        <form action={saveTags} style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", fontSize: 13 }}>
                          <input type="hidden" name="location" value={outlet.id} />
                        {keepFields}
                          <input type="hidden" name="item" value={i.id} />
                          {tagKeys.map((t) => (
                            <label key={t} title={tagLabel[t].text}>
                              <input type="checkbox" name={t} defaultChecked={i.tags.includes(t)} /> {tagLabel[t].icon}
                            </label>
                          ))}
                          <button style={{ ...button, height: 32, lineHeight: "30px", padding: "0 10px", fontSize: 14 }}>Set</button>
                        </form>
                      ) : (
                        i.tags.map((t) => tagLabel[t].icon).join(" ")
                      )
                    ) : null}
                  </td>
                  <td style={cell}>
                    <input form={formId} style={input} name="variant" size={5} placeholder={isNew && n > 0 ? "Add size" : ""} defaultValue={p?.variant ?? ""} disabled={!canEdit} />
                  </td>
                  <td style={cell}>
                    <input form={formId} style={input} name="price" inputMode="decimal" size={6} defaultValue={p ? String(p.price_centavos / 100) : ""} disabled={!canEdit} />
                  </td>
                  <td style={cell}>
                    <input form={formId} style={input} name="floor" inputMode="decimal" size={6} defaultValue={p && p.price_floor_centavos ? String(p.price_floor_centavos / 100) : ""} disabled={!canEdit} />
                  </td>
                  <td style={cell}>
                    <input form={formId} type="checkbox" name="available" defaultChecked={p ? p.is_available : true} disabled={!canEdit} />
                  </td>
                  <td style={actionCell}>
                    {canEdit ? (
                      <form id={formId} action={savePrice}>
                        <input type="hidden" name="location" value={outlet.id} />
                        {keepFields}
                        <input type="hidden" name="item" value={i.id} />
                        {p ? <input type="hidden" name="was" value={p.variant} /> : null}
                        <button style={button}>{isNew ? "Add" : "Save"}</button>
                      </form>
                    ) : null}
                  </td>
                </tr>
              );
            });
          })}
        </tbody>
      </table>
      <Pager {...view} href={pageHref} />
      {canEdit ? (
        <form action={savePrice} style={formBox}>
          <input type="hidden" name="location" value={outlet.id} />
          {keepFields}
          <strong>Add a size or price</strong>
          <div style={row}>
          <select style={input} name="item" required defaultValue="">
            <option value="" disabled>Item</option>
            {filtered.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
          <input style={input} name="variant" placeholder="Size, e.g. 12oz" size={10} />
          <input style={input} name="price" inputMode="decimal" placeholder="Price" size={7} required />
          <input style={input} name="floor" inputMode="decimal" placeholder="Lowest" size={7} />
          </div>
          <input type="hidden" name="available" value="on" />
          <div style={formActions}><button style={button}>Add</button></div>
        </form>
      ) : null}
      <p style={{ color: "#555", fontSize: 13 }}>
        {tagKeys.map((t) => `${tagLabel[t].icon} ${tagLabel[t].text}`).join(" · ")}
      </p>

      <h2 id="rules">Near-expiry discount rules</h2>
      <p style={{ color: "#555" }}>
        When more than one rule fits, the till uses the biggest discount, but never goes below an item&apos;s lowest price.
        Expired stock is never sold.{canEdit ? " Tap Edit on a rule to change its discount, timing or items." : ""}
      </p>
      <table style={table}>
        <thead>
          <tr>{["Rule", "Applies to", "When", "Discount", "Where", "Status", ""].map((h) => <th key={h} style={cell}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {(rules ?? []).map((r) => (
            <tr key={r.id} style={editing?.id === r.id ? { background: "#f3f3f3" } : undefined}>
              <td style={cell}>{r.name}</td>
              <td style={cell}>{r.item_id ? itemName.get(r.item_id) : `All ${r.category}`}</td>
              <td style={cell}>{describe(r)}</td>
              <td style={cell}>{r.percent}% off</td>
              <td style={cell}>{r.location_id ? outlet.name : "All outlets"}</td>
              <td style={cell}>{r.is_active ? <Badge tone="ok">On</Badge> : <Badge tone="info">Off</Badge>}</td>
              <td style={actionCell}>
                {canEdit ? (
                  <div style={actions}>
                  <Link href={ruleHref(r.id)} scroll={false} style={{ ...button, textDecoration: "none" }}>Edit</Link>
                  <form action={toggleRule}>
                    <input type="hidden" name="location" value={outlet.id} />
                        {keepFields}
                    <input type="hidden" name="rule" value={r.id} />
                    <input type="hidden" name="active" value={String(!r.is_active)} />
                    <button style={{ ...button, background: r.is_active ? "#777" : "#111" }}>{r.is_active ? "Turn off" : "Turn on"}</button>
                  </form>
                  </div>
                ) : null}
              </td>
            </tr>
          ))}
          {(rules ?? []).length === 0 ? <tr><td style={cell} colSpan={7}>No discount rules yet.</td></tr> : null}
        </tbody>
      </table>
      {canEdit ? (
        <div style={tableActions}>
          <Link href={ruleHref()} scroll={false} style={{ ...button, textDecoration: "none" }}>
            + Add a rule
          </Link>
        </div>
      ) : null}

      {editing || adding ? (
        <Modal title={editing ? `Edit “${editing.name}”` : "Add a rule"} closeHref={closeHref}>
          {ruleForm(editing)}
        </Modal>
      ) : null}
    </main>
  );
}
