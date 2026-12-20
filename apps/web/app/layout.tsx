import type { ReactNode } from "react";

export const metadata = {
  title: "POS and inventory",
  description: "Back office for outlets, the commissary, customer accounts and reports",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 0, padding: 24 }}>{children}</body>
    </html>
  );
}
