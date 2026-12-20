import Link from "next/link";
import type { ReactNode } from "react";

const links = [
  { href: "/", label: "Home" },
  { href: "/items", label: "Items" },
  { href: "/commissary", label: "Commissary" },
  { href: "/deliveries", label: "Deliveries" },
  { href: "/stock", label: "Stock" },
];

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div style={{ maxWidth: 960, margin: "0 auto" }}>
      <nav style={{ display: "flex", gap: 16, alignItems: "center", borderBottom: "1px solid #ddd", paddingBottom: 12 }}>
        {links.map((l) => (
          <Link key={l.href} href={l.href}>
            {l.label}
          </Link>
        ))}
        <form action="/auth/signout" method="post" style={{ marginLeft: "auto" }}>
          <button type="submit">Sign out</button>
        </form>
      </nav>
      {children}
    </div>
  );
}
