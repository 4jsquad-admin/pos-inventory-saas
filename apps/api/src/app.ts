import { Hono } from "hono";
import { makeVerifier, requireAuth, type AuthConfig, type AuthUser } from "./auth.js";
import { z } from "zod";
import { allocatePayment, discountedPrice, dueDate, invoiceStatus } from "@pos/domain";

/**
 * HTTP API. Business rules live in @pos/domain so the POS app, web app and API agree.
 * Routes under /v1 need a Supabase access token; database access comes next, behind row-level security.
 */
export function createApp(auth: AuthConfig) {
  const app = new Hono<{ Variables: { user: AuthUser } }>();
  const verify = makeVerifier(auth);

  app.get("/health", (c) => c.json({ ok: true, service: "pos-api" }));

  // Everything under /v1 needs a signed-in user.
  app.use("/v1/*", requireAuth(verify));

  app.get("/v1/me", (c) => {
    const { id, email } = c.get("user");
    return c.json({ id, email });
  });

  registerRuleRoutes(app);
  return app;
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const hhmm = z.string().regex(/^\d{1,2}:\d{2}$/);

const priceQuote = z.object({
  item: z.object({
    id: z.string(),
    category: z.string(),
    price: z.number().int().nonnegative(),
    priceFloor: z.number().int().nonnegative().optional(),
  }),
  batch: z.object({
    id: z.string(),
    itemId: z.string(),
    qtyRemaining: z.number().nonnegative(),
    madeDate: isoDate,
    expiryDate: isoDate,
  }),
  rules: z.array(
    z.object({
      id: z.string(),
      itemId: z.string().optional(),
      category: z.string().optional(),
      percent: z.number().int().min(1).max(100),
      trigger: z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("hoursBeforeClose"), hours: z.number().positive() }),
        z.object({
          kind: z.literal("daysBeforeExpiry"),
          days: z.number().int().nonnegative(),
          fromTime: hhmm.optional(),
        }),
      ]),
    }),
  ),
  context: z.object({ today: isoDate, now: hhmm, closingTime: hhmm }),
});

function registerRuleRoutes(app: Hono<{ Variables: { user: AuthUser } }>) {
  /** Preview of the price a batch sells at right now, given the outlet's discount rules. */
  app.post("/v1/pricing/quote", async (c) => {
    const parsed = priceQuote.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_request", issues: parsed.error.issues }, 400);
    const { item, batch, rules, context } = parsed.data;
    return c.json(discountedPrice(item, batch, rules, context));
  });

  const paymentTerm = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("cod") }),
    z.object({
      kind: z.literal("net"),
      days: z.union([
        z.literal(7),
        z.literal(15),
        z.literal(30),
        z.literal(45),
        z.literal(60),
        z.literal(90),
      ]),
    }),
    z.object({ kind: z.literal("consignment") }),
    z.object({ kind: z.literal("oneUpOneDown") }),
  ]);

  const invoicePreview = z.object({
    term: paymentTerm,
    invoiceDate: isoDate,
    nextDeliveryDate: isoDate.nullable().optional(),
    total: z.number().int().nonnegative(),
    payments: z.array(z.number().int().positive()).default([]),
    today: isoDate,
  });

  /** Due date and status of an invoice after a list of partial payments. */
  app.post("/v1/receivables/invoice-status", async (c) => {
    const parsed = invoicePreview.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_request", issues: parsed.error.issues }, 400);
    const { term, invoiceDate, nextDeliveryDate, total, payments, today } = parsed.data;
    const due = dueDate(term, invoiceDate, nextDeliveryDate);
    const paid = payments.reduce((sum, p) => sum + p, 0);
    return c.json({
      dueDate: due,
      amountPaid: paid,
      balance: Math.max(total - paid, 0),
      status: invoiceStatus(total, paid, due, today),
    });
  });

  const paymentSplit = z.object({
    amount: z.number().int().positive(),
    invoices: z.array(
      z.object({ id: z.string(), invoiceDate: isoDate, balance: z.number().int().nonnegative() }),
    ),
    invoiceIds: z.array(z.string()).optional(),
  });

  /** How one payment is split across a customer's open invoices. */
  app.post("/v1/receivables/allocate-payment", async (c) => {
    const parsed = paymentSplit.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_request", issues: parsed.error.issues }, 400);
    try {
      return c.json(allocatePayment(parsed.data.amount, parsed.data.invoices, parsed.data.invoiceIds));
    } catch (err) {
      return c.json({ error: "invalid_request", message: (err as Error).message }, 400);
    }
  });
}
