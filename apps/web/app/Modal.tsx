"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";

/**
 * A popup over a dimmed page. It's open while the page's address says so (for example ?edit=…),
 * so closing it means going to `closeHref`: the ✕, Cancel, the dimmed area or the Escape key.
 */
export function Modal({ title, closeHref, children }: { title: string; closeHref: string; children: ReactNode }) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const close = () => router.push(closeHref, { scroll: false });

  useEffect(() => {
    const first =
      box.current?.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea") ??
      box.current?.querySelector<HTMLElement>("button");
    first?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") router.push(closeHref, { scroll: false });
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [closeHref, router]);

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0, 0, 0, 0.45)",
        display: "grid",
        placeItems: "center",
        padding: 16,
        zIndex: 50,
      }}
    >
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{
          background: "#fff",
          borderRadius: 12,
          boxShadow: "0 20px 60px rgba(0, 0, 0, 0.3)",
          width: "min(560px, 100%)",
          maxHeight: "calc(100vh - 32px)",
          overflowY: "auto",
          padding: 24,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 12, marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: 24 }}>{title}</h2>
          <button
            type="button"
            onClick={close}
            aria-label="Close"
            style={{ border: 0, background: "none", fontSize: 22, lineHeight: 1, cursor: "pointer", padding: 4, color: "#555" }}
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
