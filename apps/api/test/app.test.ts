import { SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";

const secret = "test-secret-at-least-32-characters-long";
const app = createApp({ jwtSecret: secret });
let token = "";

const sign = (claims: Record<string, unknown>, expiresIn = "1h") =>
  new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256" })
    .setAudience("authenticated")
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(new TextEncoder().encode(secret));

beforeAll(async () => {
  token = await sign({ sub: "00000000-0000-0000-0000-000000000001", email: "owner@example.com" });
});

const post = (path: string, body: unknown, auth = token) =>
  app.request(path, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json", authorization: `Bearer ${auth}` },
  });

describe("auth", () => {
  it("leaves health open", async () => {
    const res = await app.request("/health");
    expect(await res.json()).toEqual({ ok: true, service: "pos-api" });
  });

  it("rejects requests without a token", async () => {
    expect((await app.request("/v1/me")).status).toBe(401);
  });

  it("rejects a token signed with another key", async () => {
    const forged = await new SignJWT({ sub: "x" })
      .setProtectedHeader({ alg: "HS256" })
      .setAudience("authenticated")
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode("some-other-secret-at-least-32-chars"));
    expect((await app.request("/v1/me", { headers: { authorization: `Bearer ${forged}` } })).status).toBe(401);
  });

  it("rejects an expired token", async () => {
    const old = await sign({ sub: "x" }, "-1m");
    expect((await app.request("/v1/me", { headers: { authorization: `Bearer ${old}` } })).status).toBe(401);
  });

  it("returns the signed-in user", async () => {
    const res = await app.request("/v1/me", { headers: { authorization: `Bearer ${token}` } });
    expect(await res.json()).toEqual({ id: "00000000-0000-0000-0000-000000000001", email: "owner@example.com" });
  });
});

describe("rules", () => {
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
    expect((await post("/v1/receivables/allocate-payment", { amount: -1, invoices: [] })).status).toBe(400);
  });
});
