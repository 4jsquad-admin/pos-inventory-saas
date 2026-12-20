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
