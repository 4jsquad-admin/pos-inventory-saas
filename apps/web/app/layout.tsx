import type { ReactNode } from "react";
import { AppToaster } from "./Toasts";

export const metadata = {
  title: "POS and inventory",
  description: "Back office for outlets, the commissary, customer accounts and reports",
};

// Black and white, with serif headings, to sit well beside a cafe's printed menu and logo.
const theme = `
  h1, h2, h3 { font-family: Georgia, "Times New Roman", serif; font-weight: 500; letter-spacing: 0.01em; }
  a { color: #111; text-underline-offset: 3px; }
  a:hover { color: #555; }
`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <style>{theme}</style>
      </head>
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 0, padding: 24, color: "#111" }}>
        {children}
        <AppToaster />
      </body>
    </html>
  );
}
