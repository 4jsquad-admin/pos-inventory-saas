import type { SupabaseClient } from "@supabase/supabase-js";

export interface StockRow {
  item_id: string;
  qty: number;
  next_expiry: string | null;
  value_centavos: number;
}

export interface ExpiryRow {
  batch_id: string;
  item_id: string;
  qty_remaining: number;
  made_date: string;
  expiry_date: string | null;
  status: "expired" | "expires_today" | "expires_tomorrow" | "ok" | "no_expiry";
}

export async function stockAt(supabase: SupabaseClient, locationId: string) {
  const [{ data: stock, error: e1 }, { data: batches, error: e2 }] = await Promise.all([
    supabase.from("stock_on_hand").select("item_id, qty, next_expiry, value_centavos").eq("location_id", locationId).returns<StockRow[]>(),
    supabase
      .from("batch_expiry_status")
      .select("batch_id, item_id, qty_remaining, made_date, expiry_date, status")
      .eq("location_id", locationId)
      .order("expiry_date", { nullsFirst: false })
      .returns<ExpiryRow[]>(),
  ]);
  if (e1 || e2) throw new Error((e1 ?? e2)!.message);
  return { stock: stock ?? [], batches: batches ?? [] };
}

export const expiryLabel: Record<ExpiryRow["status"], { text: string; tone: "bad" | "warn" | "ok" | "info" }> = {
  expired: { text: "Expired", tone: "bad" },
  expires_today: { text: "Expires today", tone: "warn" },
  expires_tomorrow: { text: "Expires tomorrow", tone: "info" },
  ok: { text: "Fresh", tone: "ok" },
  no_expiry: { text: "No expiry", tone: "ok" },
};

/** Turns a database error into a message for staff. */
export function friendly(error: { code?: string; message: string }): string {
  if (error.code === "42501") return "Your role can't do this. Ask an owner or manager.";
  return error.message;
}
