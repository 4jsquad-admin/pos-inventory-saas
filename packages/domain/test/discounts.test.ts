import { describe, expect, it } from "vitest";
import { discountedPrice, type Batch, type DiscountRule, type PricedItem } from "../src/index.js";

const croissant: PricedItem = { id: "croissant", category: "pastry", price: 9500, priceFloor: 4000 };
const today = "2026-12-20";
const lastDay: Batch = { id: "b1", itemId: "croissant", qtyRemaining: 5, madeDate: today, expiryDate: today };
const tomorrow: Batch = { ...lastDay, id: "b2", expiryDate: "2026-12-21" };

const rules: DiscountRule[] = [
  { id: "two-hours", category: "pastry", trigger: { kind: "hoursBeforeClose", hours: 2 }, percent: 30 },
  { id: "last-hour", category: "pastry", trigger: { kind: "hoursBeforeClose", hours: 1 }, percent: 50 },
];
const ctx = (now: string) => ({ today, now, closingTime: "21:00" });

describe("discountedPrice", () => {
  it("is full price before the trigger time", () => {
    expect(discountedPrice(croissant, lastDay, rules, ctx("18:59"))).toEqual({ price: 9500, ruleId: null, percent: 0 });
  });

  it("applies 30% from two hours before closing", () => {
    expect(discountedPrice(croissant, lastDay, rules, ctx("19:00"))).toEqual({ price: 6650, ruleId: "two-hours", percent: 30 });
  });

  it("takes the bigger discount in the last hour", () => {
    expect(discountedPrice(croissant, lastDay, rules, ctx("20:15"))).toEqual({ price: 4750, ruleId: "last-hour", percent: 50 });
  });

  it("keeps a fresh batch of the same item at full price", () => {
    expect(discountedPrice(croissant, tomorrow, rules, ctx("20:15")).price).toBe(9500);
  });

  it("never goes below the price floor", () => {
    const deep: DiscountRule[] = [{ id: "deep", itemId: "croissant", trigger: { kind: "hoursBeforeClose", hours: 1 }, percent: 80 }];
    expect(discountedPrice(croissant, lastDay, deep, ctx("20:30"))).toEqual({ price: 4000, ruleId: "deep", percent: 58 });
  });

  it("handles a day-2 rule that starts in the afternoon", () => {
    const loaf: PricedItem = { id: "loaf", category: "cake", price: 20000 };
    const batch: Batch = { id: "b3", itemId: "loaf", qtyRemaining: 2, madeDate: "2026-12-19", expiryDate: today };
    const rule: DiscountRule[] = [{ id: "day2", category: "cake", trigger: { kind: "daysBeforeExpiry", days: 0, fromTime: "14:00" }, percent: 25 }];
    expect(discountedPrice(loaf, batch, rule, ctx("13:00")).price).toBe(20000);
    expect(discountedPrice(loaf, batch, rule, ctx("14:00")).price).toBe(15000);
  });
});
