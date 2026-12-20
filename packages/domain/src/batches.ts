import { addDays, type IsoDate } from "./dates.js";

export interface Batch {
  id: string;
  itemId: string;
  qtyRemaining: number;
  madeDate: IsoDate;
  /** Last day the batch may be sold. */
  expiryDate: IsoDate;
}

/**
 * Last sellable day for something made on `madeDate`.
 * A shelf life of 1 day means it must sell the same day.
 */
export function expiryDateFor(madeDate: IsoDate, shelfLifeDays: number): IsoDate {
  if (!Number.isInteger(shelfLifeDays) || shelfLifeDays < 1) {
    throw new Error(`Shelf life must be a whole number of days, at least 1 (got ${shelfLifeDays})`);
  }
  return addDays(madeDate, shelfLifeDays - 1);
}

export interface FifoAllocation {
  batchId: string;
  qty: number;
}

export interface FifoResult {
  allocations: FifoAllocation[];
  /** Quantity that could not be covered by stock (0 when fully covered). */
  shortfall: number;
}

/**
 * Takes `qty` from the batches that expire first (then oldest made date),
 * skipping batches already past expiry on `onDate`.
 */
export function allocateFifo(batches: readonly Batch[], qty: number, onDate: IsoDate): FifoResult {
  if (qty < 0) throw new Error("Quantity cannot be negative");
  const sellable = batches
    .filter((b) => b.qtyRemaining > 0 && b.expiryDate >= onDate)
    .sort((a, b) =>
      a.expiryDate === b.expiryDate
        ? a.madeDate.localeCompare(b.madeDate)
        : a.expiryDate.localeCompare(b.expiryDate),
    );

  const allocations: FifoAllocation[] = [];
  let remaining = qty;
  for (const batch of sellable) {
    if (remaining <= 0) break;
    const take = Math.min(batch.qtyRemaining, remaining);
    allocations.push({ batchId: batch.id, qty: take });
    remaining -= take;
  }
  return { allocations, shortfall: remaining };
}
