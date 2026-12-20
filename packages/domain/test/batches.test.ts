import { describe, expect, it } from "vitest";
import { allocateFifo, expiryDateFor, type Batch } from "../src/index.js";

describe("expiryDateFor", () => {
  it("same-day items expire the day they are made", () => {
    expect(expiryDateFor("2026-12-20", 1)).toBe("2026-12-20");
  });
  it("3-day items are sellable through the third day", () => {
    expect(expiryDateFor("2026-12-30", 3)).toBe("2027-01-01");
  });
  it("rejects a zero shelf life", () => {
    expect(() => expiryDateFor("2026-12-20", 0)).toThrow();
  });
});

describe("allocateFifo", () => {
  const batches: Batch[] = [
    { id: "fresh", itemId: "croissant", qtyRemaining: 10, madeDate: "2026-12-20", expiryDate: "2026-12-21" },
    { id: "old", itemId: "croissant", qtyRemaining: 4, madeDate: "2026-12-19", expiryDate: "2026-12-20" },
    { id: "expired", itemId: "croissant", qtyRemaining: 5, madeDate: "2026-12-18", expiryDate: "2026-12-19" },
  ];

  it("sells the batch closest to expiry first and skips expired stock", () => {
    expect(allocateFifo(batches, 6, "2026-12-20")).toEqual({
      allocations: [
        { batchId: "old", qty: 4 },
        { batchId: "fresh", qty: 2 },
      ],
      shortfall: 0,
    });
  });

  it("reports a shortfall when stock runs out", () => {
    expect(allocateFifo(batches, 20, "2026-12-20").shortfall).toBe(6);
  });
});
