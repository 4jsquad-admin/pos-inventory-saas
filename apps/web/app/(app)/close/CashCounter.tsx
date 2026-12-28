"use client";

import { useMemo, useState } from "react";
import { button, formActions, input } from "../../ui";

const BILLS = [1000, 500, 200, 100, 50, 20] as const;

const peso = (centavos: number) =>
  `₱${(centavos / 100).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const toCentavos = (s: string) => {
  const n = Number(s.replace(/[,₱\s]/g, ""));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : 0;
};

/**
 * Count the drawer by bill, plus coins as one amount. Shows the total and how far it is from
 * what should be there as you type, then submits the count with the close.
 */
export function CashCounter({ cashSalesCentavos, defaultFloat }: { cashSalesCentavos: number; defaultFloat: string }) {
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [coins, setCoins] = useState("");
  const [float, setFloat] = useState(defaultFloat);

  const counted = useMemo(
    () => BILLS.reduce((sum, b) => sum + b * 100 * (Math.max(0, Math.floor(Number(counts[b] ?? 0))) || 0), 0) + toCentavos(coins),
    [counts, coins],
  );
  const expected = toCentavos(float) + cashSalesCentavos;
  const diff = counted - expected;
  const denominations = JSON.stringify({
    ...Object.fromEntries(BILLS.filter((b) => Number(counts[b]) > 0).map((b) => [String(b), Math.floor(Number(counts[b]))])),
    ...(toCentavos(coins) ? { coins: toCentavos(coins) } : {}),
  });
  const cell = { padding: "6px 8px", borderBottom: "1px solid #eee" } as const;

  return (
    <>
      <label style={{ display: "grid", gap: 4, width: 220, marginBottom: 16 }}>
        Opening float (₱)
        <input style={input} name="float" inputMode="decimal" value={float} onChange={(e) => setFloat(e.target.value)} required />
      </label>
      <table style={{ borderCollapse: "collapse", marginBottom: 12 }}>
        <thead>
          <tr>
            <th style={{ ...cell, textAlign: "left" }}>Bill</th>
            <th style={{ ...cell, textAlign: "left" }}>How many</th>
            <th style={{ ...cell, textAlign: "right" }}>Amount</th>
          </tr>
        </thead>
        <tbody>
          {BILLS.map((b) => (
            <tr key={b}>
              <td style={cell}>₱{b.toLocaleString("en-PH")}</td>
              <td style={cell}>
                <input
                  style={{ ...input, width: 100 }}
                  inputMode="numeric"
                  aria-label={`Number of ₱${b} bills`}
                  value={counts[b] ?? ""}
                  onChange={(e) => setCounts({ ...counts, [b]: e.target.value.replace(/\D/g, "") })}
                />
              </td>
              <td style={{ ...cell, textAlign: "right" }}>{peso(b * 100 * (Number(counts[b]) || 0))}</td>
            </tr>
          ))}
          <tr>
            <td style={cell}>Coins (total ₱)</td>
            <td style={cell}>
              <input style={{ ...input, width: 100 }} inputMode="decimal" aria-label="Coins total" value={coins} onChange={(e) => setCoins(e.target.value)} />
            </td>
            <td style={{ ...cell, textAlign: "right" }}>{peso(toCentavos(coins))}</td>
          </tr>
          <tr>
            <td style={{ ...cell, fontWeight: 600 }} colSpan={2}>Cash counted</td>
            <td style={{ ...cell, textAlign: "right", fontWeight: 600 }}>{peso(counted)}</td>
          </tr>
          <tr>
            <td style={cell} colSpan={2}>Should be in the drawer (float + cash sales)</td>
            <td style={{ ...cell, textAlign: "right" }}>{peso(expected)}</td>
          </tr>
          <tr>
            <td style={{ ...cell, fontWeight: 600 }} colSpan={2}>Difference</td>
            <td style={{ ...cell, textAlign: "right", fontWeight: 600, color: diff === 0 ? "#15803d" : "#c62828" }}>
              {diff === 0 ? "Balanced" : `${diff < 0 ? "Short" : "Over"} ${peso(Math.abs(diff))}`}
            </td>
          </tr>
        </tbody>
      </table>
      <input type="hidden" name="counted" value={counted} />
      <input type="hidden" name="denominations" value={denominations} />
      <label style={{ display: "grid", gap: 4, maxWidth: 520 }}>
        Note {diff !== 0 ? "(required: why is the cash short or over?)" : "(optional)"}
        <textarea name="note" rows={2} style={{ ...input, height: "auto", padding: 8 }} required={diff !== 0} />
      </label>
      <div style={{ ...formActions, maxWidth: 520 }}>
        <button style={button}>Close the day</button>
      </div>
    </>
  );
}
