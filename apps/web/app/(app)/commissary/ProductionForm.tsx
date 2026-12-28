"use client";

import { useState } from "react";
import { button, field, formActions, formBox, input, row } from "../../ui";

export interface Option {
  id: string;
  name: string;
  unit: string;
}

export interface RecipeInfo {
  yield_qty: number;
  lines: { ingredient_id: string; qty: number }[];
}

const ROWS = 6;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Record production. Picking an item with a recipe, or changing the quantity made, fills in
 * the ingredients scaled to that quantity; they can still be changed before saving.
 */
export function ProductionForm({
  action,
  location,
  outputs,
  ingredients,
  recipes,
}: {
  action: (form: FormData) => void;
  location: string;
  outputs: Option[];
  ingredients: Option[];
  recipes: Record<string, RecipeInfo>;
}) {
  const [item, setItem] = useState(outputs[0]?.id ?? "");
  const [made, setMade] = useState("");
  const [rows, setRows] = useState<{ id: string; qty: string }[]>(() => Array.from({ length: ROWS }, () => ({ id: "", qty: "" })));

  function fill(nextItem: string, nextMade: string) {
    const r = recipes[nextItem];
    const n = Number(nextMade);
    if (!r) return;
    const scale = n > 0 ? n / r.yield_qty : 0;
    setRows(Array.from({ length: Math.max(ROWS, r.lines.length) }, (_, i) => {
      const l = r.lines[i];
      return l ? { id: l.ingredient_id, qty: scale ? String(round3(l.qty * scale)) : "" } : { id: "", qty: "" };
    }));
  }

  const recipe = recipes[item];
  const unit = outputs.find((o) => o.id === item)?.unit ?? "";

  return (
    <form action={action} style={formBox}>
      <input type="hidden" name="location" value={location} />
      <div style={row}>
        <label style={field}>
          Made
          <select style={input} name="item" required value={item} onChange={(e) => { setItem(e.target.value); fill(e.target.value, made); }}>
            {outputs.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.unit})</option>)}
          </select>
        </label>
        <label style={field}>
          Quantity made
          <input style={input} name="qty" inputMode="decimal" size={6} required value={made} onChange={(e) => { setMade(e.target.value); fill(item, e.target.value); }} />
        </label>
      </div>
      <p style={{ margin: "4px 0", color: recipe ? "#15803d" : "#555" }}>
        {recipe
          ? `Filled in from the recipe (one batch makes ${recipe.yield_qty} ${unit}). Change any amount if you used more or less.`
          : "No recipe for this item yet. Enter the ingredients used, or add a recipe on the Recipes page."}{" "}
        Ingredients are taken from the lots that expire first.
      </p>
      {rows.map((r, i) => (
        <div key={i} style={{ ...row, marginBottom: 6 }}>
          <select
            style={input}
            name={`input_item_${i + 1}`}
            value={r.id}
            aria-label={`Ingredient ${i + 1}`}
            onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, id: e.target.value } : x)))}
          >
            <option value="">(none)</option>
            {ingredients.filter((g) => g.id !== item).map((g) => <option key={g.id} value={g.id}>{g.name} ({g.unit})</option>)}
          </select>
          <input
            style={input}
            name={`input_qty_${i + 1}`}
            inputMode="decimal"
            size={6}
            placeholder="Qty"
            aria-label={`Amount ${i + 1}`}
            value={r.qty}
            onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))}
          />
        </div>
      ))}
      <div style={formActions}><button style={button}>Record production</button></div>
    </form>
  );
}
