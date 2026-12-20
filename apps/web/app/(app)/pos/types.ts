export type MenuTag = "crowd_favorite" | "must_try" | "best_with_oatmilk";

export const tagLabel: Record<MenuTag, { icon: string; text: string }> = {
  crowd_favorite: { icon: "★", text: "Crowd's Favorite" },
  must_try: { icon: "♡", text: "Must Try!" },
  best_with_oatmilk: { icon: "◐", text: "Best with Oatmilk" },
};

export interface Variant {
  /** e.g. "16oz"; "" when the item has a single price. */
  variant: string;
  price_centavos: number;
}

export interface MenuRow {
  item_id: string;
  name: string;
  category: string | null;
  unit: string;
  holds_stock: boolean;
  tags: MenuTag[];
  is_addon: boolean;
  /** Categories this add-on is offered with; empty means all. */
  addon_for: string[];
  variants: Variant[];
  /** Cheapest size. */
  list_price_centavos: number;
  /** Null for made-to-order items, which don't hold stock. */
  qty_available: number | null;
  deal_qty: number;
  deal_price_centavos: number | null;
  deal_percent: number | null;
}

export interface CartLine {
  item_id: string;
  variant: string;
  qty: number;
}

export type PaymentMethod = "cash" | "gcash" | "maya" | "card" | "bank_transfer";

export interface Payment {
  method: PaymentMethod;
  amount_centavos: number;
  reference?: string;
}

export interface QuoteLine {
  item_id: string;
  variant: string;
  qty: number;
  expiry_date: string | null;
  list_price_centavos: number;
  unit_price_centavos: number;
  discount_percent: number;
  line_total_centavos: number;
}

export interface Quote {
  lines: QuoteLine[];
  subtotal_centavos: number;
  discount_centavos: number;
  total_centavos: number;
}

export interface SaleResult {
  sale_id: string;
  slip_no: number;
  total_centavos: number;
  change_centavos: number;
  duplicate: boolean;
}

export const methodLabel: Record<PaymentMethod, string> = {
  cash: "Cash",
  gcash: "GCash",
  maya: "Maya",
  card: "Card",
  bank_transfer: "Bank transfer",
};
