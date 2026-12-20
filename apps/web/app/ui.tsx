import type { CSSProperties, ReactNode } from "react";

export const field: CSSProperties = { display: "grid", gap: 4, marginBottom: 12 };
export const input: CSSProperties = { padding: 8, fontSize: 16, border: "1px solid #bbb", borderRadius: 6 };
export const button: CSSProperties = {
  padding: "10px 16px",
  fontSize: 16,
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

/** Shows ?error= or ?ok= messages that server actions redirect back with. */
export function Flash({ error, ok }: { error?: string; ok?: string }) {
  if (error) return <p style={{ background: "#fde8ea", color: "#b00020", padding: 10, borderRadius: 6 }}>{error}</p>;
  if (ok) return <p style={{ background: "#e6f4ea", color: "#1e6b34", padding: 10, borderRadius: 6 }}>{ok}</p>;
  return null;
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
  if (!initials) {
    return <span style={{ ...box, fontSize: 22 * size, letterSpacing: "0.08em", textTransform: "uppercase" }}>{name}</span>;
  }
  return (
    <span style={box} aria-label={name}>
      <span style={{ fontSize: 40 * size, lineHeight: 1, fontWeight: 400 }}>{first}</span>
      <span style={{ width: 1.5, alignSelf: "stretch", background: "#111" }} />
      <span style={{ display: "grid", gap: 4 * size, fontSize: 13 * size, letterSpacing: "0.45em", textTransform: "uppercase" }}>
        {rest.map((w, i) => (
          <span key={i}>{w}</span>
        ))}
      </span>
    </span>
  );
}
