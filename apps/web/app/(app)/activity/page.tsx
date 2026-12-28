import { orgContext } from "../../../lib/org";
import { Badge, button, cell, input, Pager, row, table, withQuery } from "../../ui";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;
const VIEWERS = ["owner", "admin", "commissary_manager", "outlet_manager"];

interface Entry {
  id: number;
  created_at: string;
  actor_id: string | null;
  actor_email: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  label: string | null;
  details: Record<string, unknown>;
  total: number;
}

// The "What" filter: each choice covers one or more kinds of record.
const KINDS: Record<string, { label: string; entities: string[] }> = {
  sales: { label: "Sales, voids and day closings", entities: ["sale", "day_close"] },
  prices: { label: "Menu prices", entities: ["menu_price"] },
  rules: { label: "Discount rules", entities: ["discount_rule"] },
  items: { label: "Items", entities: ["item"] },
  stock: { label: "Stock and deliveries", entities: ["stock", "transfer"] },
  orders: { label: "Orders and recipes", entities: ["order", "recipe"] },
  team: { label: "Team and invites", entities: ["member", "invite"] },
  setup: { label: "Company, outlets and storage", entities: ["organization", "business", "location", "storage_area"] },
};

const ENTITY_NAMES: Record<string, string> = {
  sale: "Sale",
  order: "Order",
  recipe: "Recipe",
  day_close: "Day close",
  menu_price: "Price",
  discount_rule: "Discount rule",
  item: "Item",
  stock: "Stock",
  transfer: "Delivery",
  member: "Team member",
  invite: "Invite",
  organization: "Company",
  business: "Business",
  location: "Location",
  storage_area: "Storage area",
};

const ACTIONS: Record<string, { label: string; tone: "bad" | "warn" | "ok" | "info" }> = {
  create: { label: "Added", tone: "ok" },
  update: { label: "Changed", tone: "info" },
  delete: { label: "Deleted", tone: "bad" },
  sell: { label: "Sold", tone: "ok" },
  void: { label: "Voided", tone: "bad" },
  reopen: { label: "Reopened", tone: "warn" },
  save: { label: "Saved", tone: "info" },
  resolve: { label: "Resolved", tone: "warn" },
  dispatch: { label: "Dispatched", tone: "info" },
  receive: { label: "Received", tone: "ok" },
  accept: { label: "Joined", tone: "ok" },
  supplier_receipt: { label: "Stock received", tone: "ok" },
  produce: { label: "Produced", tone: "ok" },
  waste: { label: "Written off", tone: "warn" },
  adjust: { label: "Adjusted", tone: "warn" },
  customer_return: { label: "Returned", tone: "warn" },
  issue: { label: "Issued", tone: "info" },
  carry_over: { label: "Carried over", tone: "info" },
};

// Friendly names for changed fields; anything not listed is shown with underscores as spaces.
const FIELDS: Record<string, string> = {
  price_centavos: "Price",
  price_floor_centavos: "Lowest price",
  cost_centavos: "Cost",
  is_available: "On the menu",
  is_active: "Active",
  percent: "Discount %",
  hours: "Hours before closing",
  days: "Days before expiry",
  from_time: "From",
  trigger_kind: "When",
  location_id: "Outlet",
  item_id: "Item",
  shelf_life_days: "Shelf life (days)",
  par_level: "Par level",
  opening_time: "Opens",
  closing_time: "Closes",
  sort_order: "Menu order",
  is_addon: "Add-on",
  addon_for: "Add-on for",
};

const manilaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
const isDate = (s?: string) => /^\d{4}-\d{2}-\d{2}$/.test(s ?? "");

const when = (iso: string) =>
  new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" }).format(new Date(iso));

const pesoOf = (v: unknown) =>
  typeof v === "number" ? `₱${(v / 100).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "none";

function show(field: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "none";
  if (field.endsWith("_centavos")) return pesoOf(v);
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (Array.isArray(v)) return v.length ? v.join(", ") : "none";
  if (field.endsWith("_id")) return "another one";
  return String(v);
}

function describe(e: Entry): string {
  const d = e.details ?? {};
  if (e.action === "update" && d.changes && typeof d.changes === "object") {
    return Object.entries(d.changes as Record<string, { from: unknown; to: unknown }>)
      .map(([k, c]) => `${FIELDS[k] ?? k.replace(/_/g, " ")}: ${show(k, c.from)} → ${show(k, c.to)}`)
      .join("; ");
  }
  if (e.action === "sell") return `Total ${pesoOf(d.total_centavos)}${d.discount_centavos ? `, discount ${pesoOf(d.discount_centavos)}` : ""}`;
  if (e.action === "void" || e.action === "reopen") return d.reason ? `Reason: ${String(d.reason)}` : "";
  if (e.entity === "day_close" && d.new) {
    const r = d.new as Record<string, unknown>;
    const diff = Number(r.difference_centavos ?? 0);
    return `Counted ${pesoOf(r.counted_cash_centavos)}, ${diff === 0 ? "balanced" : `${diff < 0 ? "short" : "over"} ${pesoOf(Math.abs(diff))}`}${r.note ? ` (${String(r.note)})` : ""}`;
  }
  if (e.action === "receive" && e.entity === "transfer") return d.short ? "Some items arrived short" : "Everything arrived";
  if (e.action === "resolve") {
    const how = d.resolution === "returned" ? "Not loaded, back in stock" : `Written off ${pesoOf(d.written_off_centavos)}`;
    return `${how}${d.note ? `: ${String(d.note)}` : ""}`;
  }
  if (Array.isArray(d.lines) || Array.isArray(d.ingredients)) {
    const list = ((d.lines ?? d.ingredients) as { name: string; qty: number; unit: string }[]).map((l) => `${l.name} ${l.qty} ${l.unit}`).join(", ");
    return d.yield ? `Makes ${String(d.yield)}: ${list}` : list;
  }
  if (e.entity === "stock") return d.reason ? `Reason: ${String(d.reason)}` : "";
  if (e.entity === "menu_price") {
    const r = (d.new ?? d.old) as Record<string, unknown> | undefined;
    return r ? `Price ${pesoOf(r.price_centavos)}` : "";
  }
  if (e.entity === "discount_rule") {
    const r = (d.new ?? d.old) as Record<string, unknown> | undefined;
    return r ? `${String(r.percent)}% off` : "";
  }
  return "";
}

export default async function ActivityPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; who?: string; what?: string; page?: string }>;
}) {
  const { supabase, org, role } = await orgContext();
  if (!VIEWERS.includes(role)) {
    return (
      <main>
        <h1>Activity</h1>
        <p>Only owners, admins and managers can see the activity log.</p>
      </main>
    );
  }
  const params = await searchParams;
  const to = isDate(params.to) ? params.to! : manilaToday();
  const from = isDate(params.from) ? params.from! : new Date(Date.parse(to) - 6 * 86400000).toISOString().slice(0, 10);
  const kind = params.what && KINDS[params.what] ? params.what : "";
  const who = params.who ?? "";
  const page = Math.max(1, Math.floor(Number(params.page) || 1));

  const [{ data, error }, { data: people }] = await Promise.all([
    supabase.rpc("activity_feed", {
      p_org: org.id,
      p_from: from,
      p_to: to,
      p_actor: who || null,
      p_entities: kind ? KINDS[kind]!.entities : null,
      p_limit: PAGE_SIZE,
      p_offset: (page - 1) * PAGE_SIZE,
    }),
    supabase.rpc("activity_people", { p_org: org.id }),
  ]);
  if (error) throw new Error(error.message);
  const entries = (data ?? []) as Entry[];
  const total = Number(entries[0]?.total ?? 0);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const here = { from, to, who, what: kind };

  return (
    <main>
      <h1>Activity</h1>
      <p style={{ color: "#555" }}>
        Every add, change, delete, sale, void and stock movement, with who did it and when (Manila time). Entries can&apos;t be
        changed or deleted.
      </p>
      <form action="/activity" style={{ ...row, margin: "8px 0 16px" }}>
        <label style={{ display: "grid", gap: 4 }}>
          From
          <input style={input} type="date" name="from" defaultValue={from} />
        </label>
        <label style={{ display: "grid", gap: 4 }}>
          To
          <input style={input} type="date" name="to" defaultValue={to} />
        </label>
        <label style={{ display: "grid", gap: 4 }}>
          Who
          <select style={input} name="who" defaultValue={who}>
            <option value="">Everyone</option>
            {((people ?? []) as { user_id: string; email: string }[]).map((p) => (
              <option key={p.user_id} value={p.user_id}>{p.email}</option>
            ))}
          </select>
        </label>
        <label style={{ display: "grid", gap: 4 }}>
          What
          <select style={input} name="what" defaultValue={kind}>
            <option value="">Everything</option>
            {Object.entries(KINDS).map(([k, v]) => (
              <option key={k} value={k}>{v.label}</option>
            ))}
          </select>
        </label>
        <button style={button}>Show</button>
      </form>

      <table style={table}>
        <thead>
          <tr>
            <th style={cell}>When</th>
            <th style={cell}>Who</th>
            <th style={cell}>Action</th>
            <th style={cell}>What</th>
            <th style={cell}>Details</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => {
            const a = e.entity === "day_close" && e.action === "create" ? { label: "Closed day", tone: "info" as const } : (ACTIONS[e.action] ?? { label: e.action, tone: "info" as const });
            return (
              <tr key={e.id}>
                <td style={{ ...cell, whiteSpace: "nowrap" }}>{when(e.created_at)}</td>
                <td style={cell}>{e.actor_email ?? (e.actor_id ? "Removed user" : "System")}</td>
                <td style={cell}><Badge tone={a.tone}>{a.label}</Badge></td>
                <td style={cell}>
                  <span style={{ color: "#666" }}>{ENTITY_NAMES[e.entity] ?? e.entity}</span>
                  {e.label ? <> · {e.label}</> : null}
                </td>
                <td style={{ ...cell, color: "#333" }}>{describe(e)}</td>
              </tr>
            );
          })}
          {entries.length === 0 ? <tr><td style={cell} colSpan={5}>Nothing recorded for these filters.</td></tr> : null}
        </tbody>
      </table>
      <Pager
        page={Math.min(page, pages)}
        pages={pages}
        total={total}
        from={total ? (page - 1) * PAGE_SIZE + 1 : 0}
        to={Math.min(page * PAGE_SIZE, total)}
        href={(n) => withQuery("/activity", { ...here, page: n })}
      />
    </main>
  );
}
