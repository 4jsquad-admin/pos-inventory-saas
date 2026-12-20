import { describe, expect, it } from "vitest";
import { agingBucket, allocatePayment, consignmentUnitsSold, dueDate, invoiceStatus } from "../src/index.js";

describe("dueDate", () => {
  it("COD is due on delivery", () => {
    expect(dueDate({ kind: "cod" }, "2026-12-20")).toBe("2026-12-20");
  });
  it("net terms add the term's days", () => {
    expect(dueDate({ kind: "net", days: 30 }, "2026-12-20")).toBe("2027-01-19");
    expect(dueDate({ kind: "net", days: 7 }, "2026-12-28")).toBe("2027-01-04");
  });
  it("1 Up 1 Down is due on the next delivery, unknown until scheduled", () => {
    expect(dueDate({ kind: "oneUpOneDown" }, "2026-12-20")).toBeNull();
    expect(dueDate({ kind: "oneUpOneDown" }, "2026-12-20", "2026-12-23")).toBe("2026-12-23");
  });
});

describe("invoiceStatus", () => {
  it("tracks partial payment, full payment and overdue", () => {
    expect(invoiceStatus(10000, 0, "2026-12-31", "2026-12-20")).toBe("Unpaid");
    expect(invoiceStatus(10000, 4000, "2026-12-31", "2026-12-20")).toBe("Partially paid");
    expect(invoiceStatus(10000, 4000, "2026-12-31", "2027-01-01")).toBe("Overdue");
    expect(invoiceStatus(10000, 10000, "2026-12-31", "2027-01-01")).toBe("Paid");
  });
  it("is never overdue while a 1 Up 1 Down due date is unknown", () => {
    expect(invoiceStatus(10000, 0, null, "2027-06-01")).toBe("Unpaid");
  });
});

describe("agingBucket", () => {
  it("groups by days past due", () => {
    expect(agingBucket("2026-12-20", "2026-12-20")).toBe("Current");
    expect(agingBucket("2026-12-20", "2026-12-21")).toBe("1-30");
    expect(agingBucket("2026-12-20", "2027-01-20")).toBe("31-60");
    expect(agingBucket("2026-10-01", "2026-12-20")).toBe("61-90");
    expect(agingBucket("2026-09-01", "2026-12-20")).toBe("Over 90");
  });
});

describe("allocatePayment", () => {
  const invoices = [
    { id: "inv-2", invoiceDate: "2026-12-10", balance: 5000 },
    { id: "inv-1", invoiceDate: "2026-12-01", balance: 3000 },
  ];

  it("pays the oldest invoice first and splits the rest", () => {
    expect(allocatePayment(4000, invoices)).toEqual({
      allocations: [
        { invoiceId: "inv-1", amount: 3000 },
        { invoiceId: "inv-2", amount: 1000 },
      ],
      unapplied: 0,
    });
  });

  it("follows the invoices the collector picked, and keeps overpayment as credit", () => {
    expect(allocatePayment(6000, invoices, ["inv-2"])).toEqual({
      allocations: [{ invoiceId: "inv-2", amount: 5000 }],
      unapplied: 1000,
    });
  });

  it("rejects non-positive or fractional amounts", () => {
    expect(() => allocatePayment(0, invoices)).toThrow();
    expect(() => allocatePayment(10.5, invoices)).toThrow();
  });
});

describe("consignmentUnitsSold", () => {
  it("bills only what the customer sold", () => {
    expect(consignmentUnitsSold({ qtyOnHandAtLastCount: 4, qtyPlacedSinceLastCount: 20, qtyCountedNow: 6, qtyPulledOut: 3 })).toBe(15);
  });
  it("flags counts that do not add up", () => {
    expect(() => consignmentUnitsSold({ qtyOnHandAtLastCount: 0, qtyPlacedSinceLastCount: 5, qtyCountedNow: 6, qtyPulledOut: 0 })).toThrow();
  });
});
