import { agingBucket, discountedPrice } from "@pos/domain";

// Placeholder home screen. Real data arrives once Supabase auth and the API are wired in.
const sample = discountedPrice(
  { id: "croissant", category: "pastry", price: 9500, priceFloor: 4000 },
  { id: "b1", itemId: "croissant", qtyRemaining: 6, madeDate: "2026-12-20", expiryDate: "2026-12-20" },
  [{ id: "last-hour", category: "pastry", trigger: { kind: "hoursBeforeClose", hours: 1 }, percent: 50 }],
  { today: "2026-12-20", now: "20:15", closingTime: "21:00" },
);

const peso = (centavos: number) => `PHP ${(centavos / 100).toFixed(2)}`;

export default function Home() {
  return (
    <main>
      <h1>Back office</h1>
      <p>Project skeleton. Modules to come: stock, commissary, outlets, customer accounts, expenses, dashboard.</p>
      <h2>Shared rules check</h2>
      <ul>
        <li>
          Croissant in its last hour: {peso(sample.price)} ({sample.percent}% off)
        </li>
        <li>Invoice due 2026-11-30, checked on 2026-12-20: {agingBucket("2026-11-30", "2026-12-20")} days late</li>
      </ul>
    </main>
  );
}
