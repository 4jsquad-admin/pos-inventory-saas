import { addDays, daysBetween, type IsoDate } from "./dates.js";

export type PaymentTerm =
  | { kind: "cod" }
  | { kind: "net"; days: 7 | 15 | 30 | 45 | 60 | 90 }
  | { kind: "consignment" }
  | { kind: "oneUpOneDown" };

/**
 * Due date of an invoice under a payment term.
 * - COD: the delivery date.
 * - Net N days: delivery date + N.
 * - Consignment: invoices are created from a count of units sold, due on the count date.
 * - 1 Up 1 Down: due on the next delivery to the same customer; null until one is scheduled.
 */
export function dueDate(
  term: PaymentTerm,
  invoiceDate: IsoDate,
  nextDeliveryDate?: IsoDate | null,
): IsoDate | null {
  switch (term.kind) {
    case "cod":
    case "consignment":
      return invoiceDate;
    case "net":
      return addDays(invoiceDate, term.days);
    case "oneUpOneDown":
      return nextDeliveryDate ?? null;
  }
}

export type InvoiceStatus = "Unpaid" | "Partially paid" | "Paid" | "Overdue";

/** Amounts in centavos. An invoice with a balance past its due date is Overdue. */
export function invoiceStatus(
  total: number,
  amountPaid: number,
  due: IsoDate | null,
  today: IsoDate,
): InvoiceStatus {
  if (amountPaid >= total) return "Paid";
  if (due !== null && today > due) return "Overdue";
  return amountPaid > 0 ? "Partially paid" : "Unpaid";
}

export type AgingBucket = "Current" | "1-30" | "31-60" | "61-90" | "Over 90";

export function agingBucket(due: IsoDate | null, today: IsoDate): AgingBucket {
  if (due === null) return "Current";
  const late = daysBetween(due, today);
  if (late <= 0) return "Current";
  if (late <= 30) return "1-30";
  if (late <= 60) return "31-60";
  if (late <= 90) return "61-90";
  return "Over 90";
}

export interface OpenInvoice {
  id: string;
  invoiceDate: IsoDate;
  balance: number;
}

export interface PaymentAllocation {
  invoiceId: string;
  amount: number;
}

export interface PaymentAllocationResult {
  allocations: PaymentAllocation[];
  /** Amount left over after every listed invoice is paid (customer credit). */
  unapplied: number;
}

/**
 * Splits a payment across invoices. When `invoiceIds` is given, pays those in that order;
 * otherwise pays the oldest invoices first.
 */
export function allocatePayment(
  amount: number,
  invoices: readonly OpenInvoice[],
  invoiceIds?: readonly string[],
): PaymentAllocationResult {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new Error("Payment amount must be a positive whole number of centavos");
  }
  const ordered = invoiceIds
    ? invoiceIds.map((id) => {
        const inv = invoices.find((i) => i.id === id);
        if (!inv) throw new Error(`Unknown invoice: ${id}`);
        return inv;
      })
    : [...invoices].sort((a, b) =>
        a.invoiceDate === b.invoiceDate ? a.id.localeCompare(b.id) : a.invoiceDate.localeCompare(b.invoiceDate),
      );

  const allocations: PaymentAllocation[] = [];
  let left = amount;
  for (const inv of ordered) {
    if (left <= 0) break;
    if (inv.balance <= 0) continue;
    const pay = Math.min(inv.balance, left);
    allocations.push({ invoiceId: inv.id, amount: pay });
    left -= pay;
  }
  return { allocations, unapplied: left };
}
