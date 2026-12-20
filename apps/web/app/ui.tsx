import type { CSSProperties, ReactNode } from "react";

export const field: CSSProperties = { display: "grid", gap: 4, marginBottom: 12 };
export const input: CSSProperties = { padding: 8, fontSize: 16, border: "1px solid #bbb", borderRadius: 6 };
export const button: CSSProperties = {
  padding: "10px 16px",
  fontSize: 16,
  borderRadius: 6,
  border: 0,
  background: "#1f4fd1",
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
