"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import { checkout, quoteCart } from "./actions";
import {
  methodLabel,
  tagLabel,
  type CartLine,
  type MenuRow,
  type Payment,
  type PaymentMethod,
  type Quote,
  type SaleResult,
} from "./types";

const peso = (centavos: number) =>
  `₱${(centavos / 100).toLocaleString("en-PH", { minimumFractionDigits: centavos % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

const toCentavos = (typed: string) => {
  const n = Number(typed.replace(/[,₱\s]/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
};

const newRef = () => crypto.randomUUID();
const keyOf = (itemId: string, variant: string) => `${itemId}|${variant}`;
const splitKey = (key: string) => {
  const i = key.indexOf("|");
  return { item_id: key.slice(0, i), variant: key.slice(i + 1) };
};

const ink = "#111";
const tile = {
  padding: 12,
  border: "1px solid #d6d6d6",
  borderRadius: 8,
  background: "white",
  textAlign: "left" as const,
  minHeight: 96,
  display: "grid",
  gap: 4,
  alignContent: "start",
};
const small = { fontSize: 13, color: "#555" };
const btn = { padding: "10px 14px", fontSize: 16, borderRadius: 6, border: "1px solid #bbb", background: "white", color: ink, cursor: "pointer" };
const primary = { ...btn, background: ink, color: "white", border: `1px solid ${ink}` };
const sizeBtn = { ...btn, padding: "6px 8px", fontSize: 14, lineHeight: 1.2 };
const PAGE_SIZE = 12;
const FAVORITES = "★ Favorites";

export function Till({ locationId, menu }: { locationId: string; menu: MenuRow[] }) {
  const router = useRouter();
  const [cart, setCart] = useState<Map<string, number>>(new Map());
  const [quote, setQuote] = useState<Quote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [clientRef, setClientRef] = useState(newRef);
  const [done, setDone] = useState<SaleResult | null>(null);
  const [category, setCategory] = useState<string>(FAVORITES);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pending, start] = useTransition();

  const byId = useMemo(() => new Map(menu.map((m) => [m.item_id, m])), [menu]);
  const mains = useMemo(() => menu.filter((m) => !m.is_addon), [menu]);
  const addons = useMemo(() => menu.filter((m) => m.is_addon), [menu]);
  const hasFavorites = useMemo(() => mains.some((m) => m.tags.includes("crowd_favorite")), [mains]);
  const categories = useMemo(
    () => [...(hasFavorites ? [FAVORITES] : []), "All", ...new Set(mains.map((m) => m.category ?? "Other"))],
    [mains, hasFavorites],
  );
  const lines: CartLine[] = useMemo(() => [...cart].map(([key, qty]) => ({ ...splitKey(key), qty })), [cart]);

  // Re-price on the server whenever the cart changes, so discounts shown are the ones charged.
  useEffect(() => {
    let live = true;
    quoteCart(locationId, lines).then((r) => {
      if (!live) return;
      if (r.ok) {
        setQuote(r.data);
        setError(null);
      } else setError(r.error);
    });
    return () => {
      live = false;
    };
  }, [locationId, lines]);

  const total = quote?.total_centavos ?? 0;
  const paid = payments.reduce((s, p) => s + p.amount_centavos, 0);
  const due = Math.max(total - paid, 0);
  const change = Math.max(paid - total, 0);
  const countIn = (c: Map<string, number>, itemId: string) =>
    [...c].filter(([k]) => k.startsWith(itemId + "|")).reduce((s, [, q]) => s + q, 0);

  function add(itemId: string, variant: string, delta: number) {
    setDone(null);
    setCart((prev) => {
      const next = new Map(prev);
      const key = keyOf(itemId, variant);
      const row = byId.get(itemId);
      const want = (next.get(key) ?? 0) + delta;
      const other = countIn(prev, itemId) - (prev.get(key) ?? 0);
      const max = row?.qty_available == null ? Infinity : Number(row.qty_available) - other;
      if (want <= 0) next.delete(key);
      else next.set(key, Math.min(want, max));
      return next;
    });
  }

  function addPayment(cents: number) {
    if (cents <= 0) return;
    if (method !== "cash" && cents > due) {
      setError(`${methodLabel[method]} can't be more than what's due (${peso(due)}).`);
      return;
    }
    setPayments((p) => [...p, { method, amount_centavos: cents, reference: reference.trim() || undefined }]);
    setAmount("");
    setReference("");
    setError(null);
  }

  function clear() {
    setCart(new Map());
    setPayments([]);
    setAmount("");
    setReference("");
    setError(null);
    setClientRef(newRef());
  }

  function pay() {
    start(async () => {
      const r = await checkout(locationId, lines, payments, clientRef);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setDone(r.data);
      toast.success(`Order slip #${r.data.slip_no} saved`, {
        description: `Total ${peso(r.data.total_centavos)}${r.data.change_centavos > 0 ? ` · Change ${peso(r.data.change_centavos)}` : ""}`,
        duration: 8000,
      });
      clear();
      router.refresh();
    });
  }

  // Typing searches the whole menu; otherwise the chosen tab narrows it. Either way, 12 to a page.
  const term = search.trim().toLowerCase();
  const matching = mains.filter((m) =>
    term
      ? m.name.toLowerCase().includes(term)
      : category === "All" ||
        (category === FAVORITES ? m.tags.includes("crowd_favorite") : (m.category ?? "Other") === category),
  );
  const pages = Math.max(1, Math.ceil(matching.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const shown = matching.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const pick = (c: string) => {
    setCategory(c);
    setSearch("");
    setPage(1);
  };
  const addonsFor = (row: MenuRow | undefined) =>
    row && !row.is_addon ? addons.filter((a) => a.addon_for.length === 0 || a.addon_for.includes(row.category ?? "")) : [];

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 3fr) minmax(320px, 2fr)", gap: 20, alignItems: "start" }}>
      <section>
        <input
          type="search"
          placeholder="Search the menu"
          aria-label="Search the menu"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          style={{ width: "100%", boxSizing: "border-box", padding: "10px 12px", fontSize: 16, border: "1px solid #bbb", borderRadius: 6, marginBottom: 8 }}
        />
        <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 6, marginBottom: 8 }}>
          {categories.map((c) => (
            <button
              key={c}
              style={{ ...(c === category && !term ? primary : btn), padding: "6px 12px", fontSize: 14, whiteSpace: "nowrap", flex: "none" }}
              onClick={() => pick(c)}
            >
              {c}
            </button>
          ))}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))", gap: 10 }}>
          {shown.map((m) => {
            const inCart = countIn(cart, m.item_id);
            const soldOut = m.holds_stock && Number(m.qty_available ?? 0) <= inCart;
            const sized = m.variants.length > 1 || (m.variants[0]?.variant ?? "") !== "";
            const tapToAdd = !sized && !soldOut;
            return (
              <div
                key={m.item_id}
                role={tapToAdd ? "button" : undefined}
                tabIndex={tapToAdd ? 0 : undefined}
                onClick={tapToAdd ? () => add(m.item_id, "", 1) : undefined}
                onKeyDown={tapToAdd ? (e) => (e.key === "Enter" || e.key === " ") && add(m.item_id, "", 1) : undefined}
                style={{
                  ...tile,
                  cursor: tapToAdd ? "pointer" : "default",
                  opacity: soldOut ? 0.45 : 1,
                  borderColor: inCart ? ink : "#d6d6d6",
                  boxShadow: inCart ? `inset 0 0 0 1px ${ink}` : undefined,
                }}
              >
                <strong style={{ fontWeight: 600 }}>{m.name}</strong>
                {m.tags.length ? (
                  <span style={{ ...small, color: ink }}>{m.tags.map((t) => `${tagLabel[t].icon} ${tagLabel[t].text}`).join("  ")}</span>
                ) : null}
                {sized ? (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {m.variants.map((v) => (
                      <button key={v.variant} style={sizeBtn} disabled={soldOut} onClick={() => add(m.item_id, v.variant, 1)} aria-label={`Add ${m.name} ${v.variant}`}>
                        <span style={{ display: "block", fontSize: 12, color: "#555" }}>{v.variant}</span>
                        {peso(v.price_centavos)}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span>{peso(m.list_price_centavos)}</span>
                )}
                {m.deal_qty > 0 && m.deal_price_centavos !== null ? (
                  <span style={{ background: "#f1f1f1", border: "1px dashed #999", borderRadius: 4, padding: "2px 6px", fontSize: 13 }}>
                    {Number(m.deal_qty)} at {peso(m.deal_price_centavos)} ({m.deal_percent}% off)
                  </span>
                ) : null}
                {m.holds_stock ? <span style={small}>{soldOut ? "Sold out" : `${Number(m.qty_available) - inCart} left`}</span> : null}
              </div>
            );
          })}
          {shown.length === 0 ? (
            <p>{term ? `Nothing on the menu matches "${search.trim()}".` : "No items here yet. Set prices under Menu."}</p>
          ) : null}
        </div>
        {pages > 1 ? (
          <div style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "center", marginTop: 12 }}>
            <button style={{ ...btn, opacity: current === 1 ? 0.4 : 1 }} disabled={current === 1} onClick={() => setPage(current - 1)}>
              ‹ Prev
            </button>
            <span style={small}>
              Page {current} of {pages} · {matching.length} items
            </span>
            <button style={{ ...btn, opacity: current === pages ? 0.4 : 1 }} disabled={current === pages} onClick={() => setPage(current + 1)}>
              Next ›
            </button>
          </div>
        ) : null}
      </section>

      <aside style={{ border: "1px solid #d6d6d6", borderRadius: 8, padding: 16, position: "sticky", top: 12, background: "#fafafa" }}>
        <h2 style={{ marginTop: 0 }}>Order</h2>
        {done ? (
          <p style={small}>
            Last sale: slip #{done.slip_no}
            {done.change_centavos > 0 ? `, change ${peso(done.change_centavos)}` : ""}
          </p>
        ) : null}
        {cart.size === 0 ? <p style={small}>Tap an item or a size to add it.</p> : null}

        {[...cart].map(([key, qty]) => {
          const { item_id, variant } = splitKey(key);
          const row = byId.get(item_id);
          const priced = quote?.lines.filter((l) => l.item_id === item_id && l.variant === variant) ?? [];
          const offers = addonsFor(row);
          return (
            <div key={key} style={{ borderBottom: "1px solid #e5e5e5", padding: "8px 0", marginLeft: row?.is_addon ? 16 : 0 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <strong style={{ flex: 1, fontWeight: 600 }}>
                  {row?.is_addon ? "+ " : ""}
                  {row?.name}
                  {variant ? <span style={{ fontWeight: 400 }}> · {variant}</span> : null}
                </strong>
                <button style={{ ...btn, padding: "4px 12px" }} onClick={() => add(item_id, variant, -1)} aria-label={`One less ${row?.name}`}>
                  −
                </button>
                <span style={{ minWidth: 24, textAlign: "center" }}>{qty}</span>
                <button style={{ ...btn, padding: "4px 12px" }} onClick={() => add(item_id, variant, 1)} aria-label={`One more ${row?.name}`}>
                  +
                </button>
              </div>
              {priced.map((l, i) => (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", ...small }}>
                  <span>
                    {Number(l.qty)} × {peso(l.unit_price_centavos)}
                    {l.discount_percent > 0 ? ` (${l.discount_percent}% off, use by ${l.expiry_date})` : ""}
                  </span>
                  <span>{peso(l.line_total_centavos)}</span>
                </div>
              ))}
              {offers.length ? (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                  {offers.map((a) => (
                    <button
                      key={a.item_id}
                      style={{ ...btn, padding: "3px 8px", fontSize: 13, borderStyle: "dashed" }}
                      onClick={() => add(a.item_id, a.variants[0]?.variant ?? "", 1)}
                    >
                      + {a.name} {peso(a.list_price_centavos)}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}

        {quote && cart.size > 0 ? (
          <div style={{ margin: "12px 0", display: "grid", gap: 4 }}>
            {quote.discount_centavos > 0 ? (
              <>
                <Row label="Subtotal" value={peso(quote.subtotal_centavos)} />
                <Row label="Near-expiry discount" value={`−${peso(quote.discount_centavos)}`} />
              </>
            ) : null}
            <Row label={<strong>Total</strong>} value={<strong style={{ fontSize: 22 }}>{peso(total)}</strong>} />
          </div>
        ) : null}

        {cart.size > 0 ? (
          <>
            <h3 style={{ marginBottom: 8 }}>Payment</h3>
            {payments.map((p, i) => (
              <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span>
                  {methodLabel[p.method]} {p.reference ? <span style={small}>({p.reference})</span> : null}
                </span>
                <span>
                  {peso(p.amount_centavos)}{" "}
                  <button style={{ ...btn, padding: "2px 8px" }} onClick={() => setPayments((ps) => ps.filter((_, j) => j !== i))}>
                    Remove
                  </button>
                </span>
              </div>
            ))}
            {due > 0 ? (
              <>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "8px 0" }}>
                  {(Object.keys(methodLabel) as PaymentMethod[]).map((m) => (
                    <button key={m} style={m === method ? primary : btn} onClick={() => setMethod(m)}>
                      {methodLabel[m]}
                    </button>
                  ))}
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button style={btn} onClick={() => addPayment(due)}>
                    Exact {peso(due)}
                  </button>
                  {method === "cash"
                    ? [10000, 50000, 100000]
                        .filter((c) => c > due)
                        .map((c) => (
                          <button key={c} style={btn} onClick={() => addPayment(c)}>
                            {peso(c)}
                          </button>
                        ))
                    : null}
                </div>
                <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                  <input
                    style={{ padding: 8, fontSize: 16, width: 110, border: "1px solid #bbb", borderRadius: 6 }}
                    inputMode="decimal"
                    placeholder="Amount"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                  {method !== "cash" ? (
                    <input
                      style={{ padding: 8, fontSize: 16, flex: 1, border: "1px solid #bbb", borderRadius: 6 }}
                      placeholder="Reference no."
                      value={reference}
                      onChange={(e) => setReference(e.target.value)}
                    />
                  ) : null}
                  <button style={btn} onClick={() => addPayment(toCentavos(amount))}>
                    Add
                  </button>
                </div>
                <p style={small}>Still due: {peso(due)}</p>
              </>
            ) : (
              <p>{change > 0 ? <strong>Change: {peso(change)}</strong> : "Paid in full."}</p>
            )}
          </>
        ) : null}

        {error ? <p style={{ color: "#b00020" }}>{error}</p> : null}

        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <button
            style={{ ...primary, flex: 1, opacity: due > 0 || cart.size === 0 || pending ? 0.4 : 1 }}
            disabled={due > 0 || cart.size === 0 || pending}
            onClick={pay}
          >
            {pending ? "Saving…" : "Complete sale"}
          </button>
          <button style={btn} onClick={clear} disabled={pending}>
            Clear
          </button>
        </div>
      </aside>
    </div>
  );
}

function Row({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between" }}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
