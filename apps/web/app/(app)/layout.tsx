import Link from "next/link";
import type { ReactNode } from "react";

const links = [
  { href: "/", label: "Home" },
  { href: "/pos", label: "POS" },
  { href: "/sales", label: "Sales" },
  { href: "/close", label: "Close day" },
  { href: "/items", label: "Items" },
  { href: "/orders", label: "Orders" },
  { href: "/commissary", label: "Commissary" },
  { href: "/recipes", label: "Recipes" },
  { href: "/deliveries", label: "Deliveries" },
  { href: "/stock", label: "Stock" },
  { href: "/menu", label: "Menu" },
  { href: "/team", label: "Team" },
  { href: "/activity", label: "Activity" },
];

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div style={{ maxWidth: 1200, margin: "0 auto", padding: "0 16px" }}>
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
