import type { CSSProperties, ReactNode } from "react";
import { Suspense } from "react";
import { FlashToast } from "./Toasts";

export const field: CSSProperties = { display: "grid", gap: 4, marginBottom: 12 };
// Fixed heights so text boxes, date pickers, drop-downs, buttons and button-style links line up.
export const input: CSSProperties = { padding: "0 8px", height: 40, boxSizing: "border-box", fontFamily: "inherit", fontSize: 16, border: "1px solid #bbb", borderRadius: 6 };
export const button: CSSProperties = {
  display: "inline-block",
  verticalAlign: "middle",
  textAlign: "center",
  height: 40,
  boxSizing: "border-box",
  padding: "0 16px",
  fontSize: 16,
  lineHeight: "38px",
  fontFamily: "inherit",
  whiteSpace: "nowrap",
  borderRadius: 6,
  border: 0,
  background: "#111",
  color: "white",
  cursor: "pointer",
};

export function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={{ maxWidth: 420, margin: "40px auto", padding: 24, border: "1px solid #ddd", borderRadius: 10 }}>
      <h1 style={{ marginTop: 0, fontSize: 22 }}>{title}</h1>
      {children}
    </section>
  );
}

export function ErrorText({ message }: { message: string | null }) {
  return message ? <p style={{ color: "#b00020" }}>{message}</p> : null;
}

export const table: CSSProperties = { borderCollapse: "collapse", width: "100%", margin: "8px 0 24px" };
export const cell: CSSProperties = { borderBottom: "1px solid #eee", padding: "6px 8px", textAlign: "left" };
export const row: CSSProperties = { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" };
/**
 * Layout for every form and its buttons. A form is only as wide as its fields, and its buttons sit
 * in a row right under them, flush with their right edge. Under a full-width table the same row
 * lines up with the table's right edge, as do the buttons in a table's last column.
 */
export const formBox: CSSProperties = { display: "grid", gap: 4, width: "fit-content", maxWidth: "100%", marginBottom: 24 };
export const actions: CSSProperties = { display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8, flexWrap: "wrap" };
export const tableActions: CSSProperties = { ...actions, margin: "-12px 0 24px" };
export const formActions: CSSProperties = { ...actions, marginTop: 12 };
/** A row of labelled fields that ends a form: drops the fields' own bottom margin so every form's button sits the same distance below. */
export const lastRow: CSSProperties = { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end", marginBottom: -12 };
export const actionCell: CSSProperties = { borderBottom: "1px solid #eee", padding: "6px 0 6px 8px", textAlign: "right" };

/** Shows ?error= or ?ok= messages that server actions redirect back with. */
/** A page's save or error message, shown as a toast. */
export function Flash({ error, ok }: { error?: string; ok?: string }) {
  if (!error && !ok) return null;
  return (
    <Suspense fallback={null}>
      <FlashToast error={error} ok={ok} />
    </Suspense>
  );
}

export function Badge({ tone, children }: { tone: "bad" | "warn" | "ok" | "info"; children: ReactNode }) {
  const colors = { bad: "#fde8ea", warn: "#fff4d6", ok: "#e6f4ea", info: "#e8eefc" } as const;
  return <span style={{ background: colors[tone], padding: "2px 8px", borderRadius: 10, fontSize: 13 }}>{children}</span>;
}

/**
 * A business name set like a boxed serif wordmark: short initials ("CC") large on the left,
 * the rest of the name spaced out in capitals on the right. Names without initials are set whole.
 */
export function BrandMark({ name, size = 1 }: { name: string; size?: number }) {
  const [first, ...rest] = name.trim().split(/\s+/);
  const initials = first && /^[A-Z0-9&]{1,4}$/.test(first) && rest.length > 0;
  const box: CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    gap: 12 * size,
    border: "1.5px solid #111",
    padding: `${8 * size}px ${16 * size}px`,
    fontFamily: 'Georgia, "Times New Roman", serif',
    color: "#111",
    background: "white",
  };
  // "&" stays with the word after it, so "Bakery & Café" sets as BAKERY / & CAFÉ.
  const lines = rest.reduce<string[]>((acc, w) => {
    const last = acc[acc.length - 1];
    if (last === "&") acc[acc.length - 1] = `& ${w}`;
    else acc.push(w);
    return acc;
  }, []);
  if (!initials) {
    return <span style={{ ...box, fontSize: 22 * size, letterSpacing: "0.08em", textTransform: "uppercase" }}>{name}</span>;
  }
  return (
    <span style={box} aria-label={name}>
      <span style={{ fontSize: 40 * size, lineHeight: 1, fontWeight: 400 }}>{first}</span>
      <span style={{ width: 1.5, alignSelf: "stretch", background: "#111" }} />
      <span style={{ display: "grid", gap: 4 * size, fontSize: 13 * size, letterSpacing: "0.45em", textTransform: "uppercase" }}>
        {lines.map((w, i) => (
          <span key={i}>{w}</span>
        ))}
      </span>
    </span>
  );
}

/** One page of a list. Pages count from 1; out-of-range pages snap to the nearest real one. */
export function paginate<T>(rows: readonly T[], page: string | number | undefined, size: number) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const n = Math.min(Math.max(1, Math.floor(Number(page) || 1)), pages);
  return { rows: rows.slice((n - 1) * size, n * size), page: n, pages, total: rows.length, from: rows.length ? (n - 1) * size + 1 : 0, to: Math.min(n * size, rows.length) };
}

/** Previous / page numbers / next, as links that keep the rest of the query string. */
export function Pager({ page, pages, total, from, to, href }: { page: number; pages: number; total: number; from: number; to: number; href: (page: number) => string }) {
  if (pages <= 1) return total > 0 ? <p style={{ color: "#666", fontSize: 13 }}>{total} shown</p> : null;
  const nums = [...new Set([1, page - 1, page, page + 1, pages])].filter((p) => p >= 1 && p <= pages).sort((a, b) => a - b);
  const link: CSSProperties = { padding: "4px 10px", border: "1px solid #bbb", borderRadius: 6, textDecoration: "none", color: "#111" };
  return (
    <nav aria-label="Pages" style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", margin: "4px 0 24px" }}>
      <span style={{ color: "#666", fontSize: 13, marginRight: 8 }}>
        {from}–{to} of {total}
      </span>
      {page > 1 ? <a style={link} href={href(page - 1)}>‹ Prev</a> : null}
      {nums.map((p, i) => (
        <span key={p} style={{ display: "contents" }}>
          {i > 0 && p - (nums[i - 1] ?? p) > 1 ? <span>…</span> : null}
          {p === page ? (
            <span style={{ ...link, background: "#111", color: "white", borderColor: "#111" }} aria-current="page">{p}</span>
          ) : (
            <a style={link} href={href(p)}>{p}</a>
          )}
        </span>
      ))}
      {page < pages ? <a style={link} href={href(page + 1)}>Next ›</a> : null}
    </nav>
  );
}

/** Builds a link to `path` with these query params, leaving out empty ones. */
export function withQuery(path: string, params: Record<string, string | number | undefined | null>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

/** A GET form to search a list by name and narrow it to one category. */
export function ListFilter({ path, q, category, categories, keep = {} }: { path: string; q?: string; category?: string; categories: string[]; keep?: Record<string, string> }) {
  return (
    <form action={path} style={{ ...row, margin: "8px 0" }}>
      {Object.entries(keep).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <input style={{ ...input, minWidth: 220 }} type="search" name="q" placeholder="Search by name" defaultValue={q ?? ""} />
      <select style={input} name="category" defaultValue={category ?? ""}>
        <option value="">All categories</option>
        {categories.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
      <button style={button}>Filter</button>
      {q || category ? <a href={withQuery(path, keep)}>Clear</a> : null}
    </form>
  );
}
