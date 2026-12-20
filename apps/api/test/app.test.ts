import { describe, expect, it } from "vitest";
import { app } from "../src/app.js";

const post = (path: string, body: unknown) =>
  app.request(path, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

describe("api", () => {
  it("reports health", async () => {
    const res = await app.request("/health");
    expect(await res.json()).toEqual({ ok: true, service: "pos-api" });
  });

  it("quotes a markdown price for a same-day pastry", async () => {
    const res = await post("/v1/pricing/quote", {
      item: { id: "croissant", category: "pastry", price: 9500 },
      batch: { id: "b1", itemId: "croissant", qtyRemaining: 3, madeDate: "2026-12-20", expiryDate: "2026-12-20" },
      rules: [{ id: "r1", category: "pastry", percent: 30, trigger: { kind: "hoursBeforeClose", hours: 2 } }],
      context: { today: "2026-12-20", now: "19:30", closingTime: "21:00" },
    });
    expect(await res.json()).toEqual({ price: 6650, ruleId: "r1", percent: 30 });
  });

  it("tracks a net-30 invoice with a partial payment", async () => {
    const res = await post("/v1/receivables/invoice-status", {
      term: { kind: "net", days: 30 },
      invoiceDate: "2026-12-01",
      total: 100000,
      payments: [40000],
      today: "2027-01-05",
    });
    expect(await res.json()).toEqual({ dueDate: "2026-12-31", amountPaid: 40000, balance: 60000, status: "Overdue" });
  });

  it("rejects a bad request", async () => {
    const res = await post("/v1/receivables/allocate-payment", { amount: -1, invoices: [] });
    expect(res.status).toBe(400);
  });
});
