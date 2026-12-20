import { revalidatePath } from "next/cache";
import { back, centavos, num, orgContext, peso, qty, text } from "../../../lib/org";
import { button, cell, field, Flash, formActions, formBox, input, lastRow, ListFilter, Pager, paginate, row, table, withQuery } from "../../ui";

export const dynamic = "force-dynamic";

async function addItem(form: FormData) {
  "use server";
  const { supabase, org } = await orgContext();
  let shelfLife: number | null;
  let par: number | null;
  let cost: number | null;
  try {
    shelfLife = num(form, "shelf_life_days");
    par = num(form, "par_level");
    cost = centavos(form, "cost");
  } catch (e) {
    back("/items", "error", (e as Error).message);
  }
  const { error } = await supabase.from("items").insert({
    organization_id: org.id,
    name: text(form, "name"),
    type: text(form, "type"),
    category: text(form, "category") || null,
    unit: text(form, "unit") || "pc",
    cost_centavos: cost ?? 0,
    shelf_life_days: shelfLife,
    par_level: par,
  });
  if (error) back("/items", "error", error.code === "42501" ? "Only owners and admins can add items." : error.message);
  revalidatePath("/items");
  back("/items", "ok", `Added ${text(form, "name")}.`);
}

export default async function ItemsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; ok?: string; q?: string; category?: string; page?: string }>;
}) {
  const { items } = await orgContext();
  const { error, ok, q, category, page } = await searchParams;
  const categories = [...new Set(items.map((i) => i.category).filter((c): c is string => !!c))].sort();
  const term = (q ?? "").trim().toLowerCase();
  const view = paginate(
    items.filter((i) => (!term || i.name.toLowerCase().includes(term)) && (!category || i.category === category)),
    page,
    25,
  );
  return (
    <main>
      <h1>Items</h1>
      <Flash error={error} ok={ok} />
      <ListFilter path="/items" q={q} category={category} categories={categories} />
      <table style={table}>
        <thead>
          <tr>
            {["Name", "Type", "Category", "Unit", "Cost", "Shelf life", "Par level"].map((h) => (
              <th key={h} style={cell}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {view.rows.map((i) => (
            <tr key={i.id}>
              <td style={cell}>{i.name}</td>
              <td style={cell}>{i.type}</td>
              <td style={cell}>{i.category ?? ""}</td>
              <td style={cell}>{i.unit}</td>
              <td style={cell}>{peso(i.cost_centavos)}</td>
              <td style={cell}>{i.shelf_life_days ? `${i.shelf_life_days} day${i.shelf_life_days > 1 ? "s" : ""}` : "None"}</td>
              <td style={cell}>{i.par_level === null ? "" : qty(i.par_level)}</td>
            </tr>
          ))}
          {items.length === 0 ? (
            <tr>
              <td style={cell} colSpan={7}>
                No items yet. Add your raw ingredients, packaging and the things you make.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
      <Pager {...view} href={(n) => withQuery("/items", { q, category, page: n })} />

      <h2>Add an item</h2>
      <form action={addItem} style={formBox}>
        <div style={lastRow}>
        <label style={field}>
          Name
          <input style={input} name="name" required />
        </label>
        <label style={field}>
          Type
          <select style={input} name="type" defaultValue="finished">
            <option value="raw">Raw ingredient</option>
            <option value="packaging">Packaging</option>
            <option value="finished">Made at commissary</option>
            <option value="menu">Menu item</option>
          </select>
        </label>
        <label style={field}>
          Category
          <input style={input} name="category" placeholder="pastry, bread, dry" />
        </label>
        <label style={field}>
          Unit
          <input style={input} name="unit" defaultValue="pc" size={4} />
        </label>
        <label style={field}>
          Cost (PHP)
          <input style={input} name="cost" inputMode="decimal" size={7} />
        </label>
        <label style={field}>
          Shelf life (days)
          <input style={input} name="shelf_life_days" inputMode="numeric" size={4} placeholder="1 = same day" />
        </label>
        <label style={field}>
          Par level
          <input style={input} name="par_level" inputMode="decimal" size={5} />
        </label>
        </div>
        <div style={formActions}><button style={button}>Add item</button></div>
      </form>
    </main>
  );
}
