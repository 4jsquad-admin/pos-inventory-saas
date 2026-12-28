import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { num, orgContext, qty, text } from "../../../lib/org";
import { friendly } from "../../../lib/stock";
import { Modal } from "../../Modal";
import { actionCell, actions, Badge, button, cell, Flash, formActions, input, table, withQuery } from "../../ui";

export const dynamic = "force-dynamic";
const ROWS = 8;
const EDITORS = ["owner", "admin", "commissary_manager"];

interface Recipe {
  item_id: string;
  yield_qty: number;
  note: string | null;
  recipe_lines: { ingredient_id: string; qty: number }[];
}

const peso = (c: number) => `₱${(c / 100).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function back(kind: "ok" | "error", message: string, edit?: string): never {
  redirect(withQuery("/recipes", { edit: kind === "error" ? edit : undefined, [kind]: message }));
}

async function save(form: FormData) {
  "use server";
  const { supabase } = await orgContext();
  const item = text(form, "item");
  const lines: { ingredient_id: string; qty: number }[] = [];
  let yieldQty: number | null = null;
  try {
    yieldQty = num(form, "yield");
    for (let i = 1; i <= ROWS; i++) {
      const ing = text(form, `ing_${i}`);
      const amount = num(form, `qty_${i}`);
      if (ing && amount) lines.push({ ingredient_id: ing, qty: amount });
    }
  } catch (e) {
    back("error", (e as Error).message, item);
  }
  const { error } = await supabase.rpc("save_recipe", { p_item: item, p_yield: yieldQty, p_lines: lines, p_note: text(form, "note") || null });
  if (error) back("error", friendly(error), item);
  revalidatePath("/recipes");
  revalidatePath("/commissary");
  back("ok", "Recipe saved. Production will fill in these ingredients for you.");
}

async function remove(form: FormData) {
  "use server";
  const { supabase } = await orgContext();
  const { error } = await supabase.rpc("delete_recipe", { p_item: text(form, "item") });
  if (error) back("error", friendly(error), text(form, "item"));
  revalidatePath("/recipes");
  back("ok", "Recipe deleted.");
}

export default async function RecipesPage({ searchParams }: { searchParams: Promise<{ edit?: string; error?: string; ok?: string }> }) {
  const { supabase, org, items, role } = await orgContext();
  const params = await searchParams;
  const { data, error } = await supabase
    .from("recipes")
    .select("item_id, yield_qty, note, recipe_lines(ingredient_id, qty)")
    .eq("organization_id", org.id)
    .returns<Recipe[]>();
  if (error) throw new Error(error.message);

  const recipes = new Map((data ?? []).map((r) => [r.item_id, r]));
  const byId = new Map(items.map((i) => [i.id, i]));
  const made = items.filter((i) => i.type === "finished");
  const ingredients = items.filter((i) => i.type === "raw" || i.type === "packaging" || i.type === "finished");
  const canEdit = EDITORS.includes(role);
  const costPerUnit = (r: Recipe) =>
    r.recipe_lines.reduce((sum, l) => sum + Number(l.qty) * (byId.get(l.ingredient_id)?.cost_centavos ?? 0), 0) / Number(r.yield_qty);

  const editing = canEdit && params.edit ? byId.get(params.edit) : undefined;
  const current = editing ? recipes.get(editing.id) : undefined;
  const sorted = [...made].sort((a, b) => Number(recipes.has(b.id)) - Number(recipes.has(a.id)) || a.name.localeCompare(b.name));

  return (
    <main>
      <Flash error={params.error} ok={params.ok} />
      <h1>Recipes</h1>
      <p style={{ color: "#555" }}>
        What goes into one batch of each item the commissary makes, and how many it yields. Recording production fills in the
        ingredients from the recipe, and the ingredient cost per piece uses each ingredient&apos;s cost on the Items page.
      </p>
      <table style={table}>
        <thead>
          <tr>
            <th style={cell}>Item</th>
            <th style={cell}>One batch makes</th>
            <th style={cell}>Ingredients</th>
            <th style={{ ...cell, textAlign: "right" }}>Ingredient cost per piece</th>
            <th style={cell} />
          </tr>
        </thead>
        <tbody>
          {sorted.map((i) => {
            const r = recipes.get(i.id);
            return (
              <tr key={i.id}>
                <td style={cell}>{i.name}</td>
                <td style={cell}>{r ? `${qty(r.yield_qty)} ${i.unit}` : <Badge tone="warn">No recipe</Badge>}</td>
                <td style={{ ...cell, color: "#333" }}>
                  {r?.recipe_lines.map((l) => `${byId.get(l.ingredient_id)?.name ?? "?"} ${qty(l.qty)} ${byId.get(l.ingredient_id)?.unit ?? ""}`).join(", ")}
                </td>
                <td style={{ ...cell, textAlign: "right" }}>{r ? peso(costPerUnit(r)) : ""}</td>
                <td style={actionCell}>
                  {canEdit ? (
                    <div style={actions}>
                      <Link href={withQuery("/recipes", { edit: i.id })} scroll={false} style={{ ...button, textDecoration: "none" }}>
                        {r ? "Edit" : "Add recipe"}
                      </Link>
                    </div>
                  ) : null}
                </td>
              </tr>
            );
          })}
          {made.length === 0 ? <tr><td style={cell} colSpan={5}>No finished items yet. Add them on the Items page.</td></tr> : null}
        </tbody>
      </table>

      {editing ? (
        <Modal title={`Recipe: ${editing.name}`} closeHref="/recipes">
          <form action={save}>
            <input type="hidden" name="item" value={editing.id} />
            <label style={{ display: "grid", gap: 4, marginBottom: 12, width: 220 }}>
              One batch makes ({editing.unit})
              <input style={input} name="yield" inputMode="decimal" required defaultValue={current ? String(current.yield_qty) : ""} />
            </label>
            <p style={{ margin: "0 0 4px" }}>Ingredients for one batch:</p>
            {Array.from({ length: ROWS }, (_, n) => {
              const l = current?.recipe_lines[n];
              return (
                <div key={n} style={{ display: "flex", gap: 8, marginBottom: 6 }}>
                  <select style={{ ...input, flex: 1 }} name={`ing_${n + 1}`} defaultValue={l?.ingredient_id ?? ""} aria-label={`Ingredient ${n + 1}`}>
                    <option value="">(none)</option>
                    {ingredients.filter((g) => g.id !== editing.id).map((g) => (
                      <option key={g.id} value={g.id}>{g.name} ({g.unit})</option>
                    ))}
                  </select>
                  <input style={{ ...input, width: 100 }} name={`qty_${n + 1}`} inputMode="decimal" placeholder="Qty" defaultValue={l ? String(l.qty) : ""} aria-label={`Amount ${n + 1}`} />
                </div>
              );
            })}
            <label style={{ display: "grid", gap: 4, marginTop: 8 }}>
              Note
              <input style={input} name="note" defaultValue={current?.note ?? ""} placeholder="e.g. oven temperature, resting time" />
            </label>
            <div style={formActions}>
              {current ? (
                <button style={{ ...button, background: "#fff", color: "#b00020", border: "1px solid #b00020", marginRight: "auto" }} formAction={remove} formNoValidate>
                  Delete
                </button>
              ) : null}
              <Link href="/recipes" scroll={false} style={{ ...button, background: "#fff", color: "#111", border: "1px solid #bbb", textDecoration: "none" }}>Cancel</Link>
              <button style={button}>Save recipe</button>
            </div>
          </form>
        </Modal>
      ) : null}
    </main>
  );
}
