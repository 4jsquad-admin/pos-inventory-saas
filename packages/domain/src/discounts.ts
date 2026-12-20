import { daysBetween, toMinutes, type IsoDate } from "./dates.js";
import type { Batch } from "./batches.js";

/**
 * A markdown rule set by the owner.
 * - `hoursBeforeClose`: applies on the batch's last sellable day, from N hours before closing.
 * - `daysBeforeExpiry`: applies from N days before the last sellable day (0 = the last day itself),
 *   optionally starting only at `fromTime` on that first day.
 */
export type DiscountTrigger =
  | { kind: "hoursBeforeClose"; hours: number }
  | { kind: "daysBeforeExpiry"; days: number; fromTime?: string };

export interface DiscountRule {
  id: string;
  /** Rule applies when the item id or its category matches. */
  itemId?: string;
  category?: string;
  trigger: DiscountTrigger;
  /** Whole percent, 1 to 100. */
  percent: number;
}

export interface PricedItem {
  id: string;
  category: string;
  /** Prices in centavos (integers) to avoid rounding errors. */
  price: number;
  priceFloor?: number;
}

export interface DiscountContext {
  today: IsoDate;
  /** Current local time, 'HH:MM'. */
  now: string;
  /** Outlet closing time today, 'HH:MM'. */
  closingTime: string;
}

export interface DiscountedPrice {
  price: number;
  ruleId: string | null;
  percent: number;
}

function ruleMatchesItem(rule: DiscountRule, item: PricedItem): boolean {
  if (rule.itemId) return rule.itemId === item.id;
  if (rule.category) return rule.category === item.category;
  return false;
}

function ruleIsActive(rule: DiscountRule, batch: Batch, ctx: DiscountContext): boolean {
  const daysLeft = daysBetween(ctx.today, batch.expiryDate);
  if (daysLeft < 0) return false; // expired: must not be sold at all
  const nowMin = toMinutes(ctx.now);

  if (rule.trigger.kind === "hoursBeforeClose") {
    if (daysLeft !== 0) return false;
    return nowMin >= toMinutes(ctx.closingTime) - rule.trigger.hours * 60;
  }

  if (daysLeft > rule.trigger.days) return false;
  // `fromTime` only delays the start on the first day the rule applies.
  if (rule.trigger.fromTime && daysLeft === rule.trigger.days) {
    return nowMin >= toMinutes(rule.trigger.fromTime);
  }
  return true;
}

/**
 * Price for one unit from `batch` right now. The highest matching discount wins,
 * but the price never goes below the item's price floor.
 */
export function discountedPrice(
  item: PricedItem,
  batch: Batch,
  rules: readonly DiscountRule[],
  ctx: DiscountContext,
): DiscountedPrice {
  let best: DiscountRule | null = null;
  for (const rule of rules) {
    if (rule.percent < 1 || rule.percent > 100) continue;
    if (!ruleMatchesItem(rule, item) || !ruleIsActive(rule, batch, ctx)) continue;
    if (!best || rule.percent > best.percent) best = rule;
  }
  if (!best) return { price: item.price, ruleId: null, percent: 0 };

  const raw = Math.round((item.price * (100 - best.percent)) / 100);
  const floor = item.priceFloor ?? 0;
  if (raw < floor) {
    if (floor >= item.price) return { price: item.price, ruleId: null, percent: 0 };
    const effective = Math.round(((item.price - floor) / item.price) * 100);
    return { price: floor, ruleId: best.id, percent: effective };
  }
  return { price: raw, ruleId: best.id, percent: best.percent };
}
