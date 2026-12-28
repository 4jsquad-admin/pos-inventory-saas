"use server";

import { revalidatePath } from "next/cache";
import { serverClient } from "../../../lib/supabase/server";
import { friendly } from "../../../lib/stock";
import type { CartLine, Payment, Quote, SaleResult } from "./types";

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

/** Prices the cart on the server, with today's near-expiry discounts. Sells nothing. */
export async function quoteCart(location: string, lines: CartLine[]): Promise<Result<Quote>> {
  if (lines.length === 0) return { ok: true, data: { lines: [], subtotal_centavos: 0, discount_centavos: 0, total_centavos: 0 } };
  const supabase = await serverClient();
  const { data, error } = await supabase.rpc("quote_sale", { p_location: location, p_lines: lines });
  if (error) return { ok: false, error: friendly(error) };
  return { ok: true, data: data as Quote };
}

/** Records the sale. clientRef stays the same for retries of one checkout, so it can't be sold twice. */
export async function checkout(
  location: string,
  lines: CartLine[],
  payments: Payment[],
  clientRef: string,
): Promise<Result<SaleResult>> {
  const supabase = await serverClient();
  const { data, error } = await supabase.rpc("record_sale", {
    p_location: location,
    p_lines: lines,
    p_payments: payments,
    p_client_ref: clientRef,
  });
  if (error) return { ok: false, error: friendly(error) };
  revalidatePath("/pos");
  revalidatePath("/sales");
  return { ok: true, data: data as SaleResult };
}
