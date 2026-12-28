import { redirect } from "next/navigation";
import { serverClient } from "./supabase/server";

export type Role = "owner" | "admin" | "sales" | "collector" | "commissary_manager" | "outlet_manager" | "cashier";

export interface Location {
  id: string;
  name: string;
  type: "commissary" | "outlet";
  business_id: string | null;
}

export interface Item {
  id: string;
  name: string;
  type: "raw" | "packaging" | "finished" | "menu";
  category: string | null;
  unit: string;
  cost_centavos: number;
  shelf_life_days: number | null;
  par_level: number | null;
  tags: ("crowd_favorite" | "must_try" | "best_with_oatmilk")[];
  is_addon: boolean;
}

/** The signed-in user's company, role, locations and items. Sends them to sign in or set up if needed. */
export async function orgContext() {
  const supabase = await serverClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: memberships, error } = await supabase
    .from("memberships")
    .select("organization_id, role, organizations(id, name, plan)")
    .eq("user_id", user.id)
    .order("created_at")
    .returns<{ organization_id: string; role: Role; organizations: { id: string; name: string; plan: string } }[]>();
  if (error) throw new Error(error.message);
  const membership = memberships?.[0];
  if (!membership) redirect("/onboarding");
  const org = membership.organizations;

  const [{ data: locations }, { data: items }] = await Promise.all([
    supabase.from("locations").select("id, name, type, business_id").eq("organization_id", org.id).order("type").order("name").returns<Location[]>(),
    supabase
      .from("items")
      .select("id, name, type, category, unit, cost_centavos, shelf_life_days, par_level, tags, is_addon")
      .eq("organization_id", org.id)
      .eq("is_active", true)
      .order("name")
      .returns<Item[]>(),
  ]);

  return { supabase, user, org, role: membership.role, locations: locations ?? [], items: items ?? [] };
}

export const peso = (centavos: number | null | undefined) =>
  `PHP ${((centavos ?? 0) / 100).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const qty = (n: number | string | null | undefined) => Number(n ?? 0).toLocaleString("en-PH", { maximumFractionDigits: 3 });

/** Reads a required text field from a form. */
export function text(form: FormData, name: string): string {
  return String(form.get(name) ?? "").trim();
}

/** Reads an optional number field; blank means null. */
export function num(form: FormData, name: string): number | null {
  const raw = text(form, name);
  if (raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`${name} must be a number`);
  return n;
}

/** Peso amount typed by a user (e.g. "45.50") to centavos. */
export function centavos(form: FormData, name: string): number | null {
  const n = num(form, name);
  return n === null ? null : Math.round(n * 100);
}

/** Redirects back with a message shown at the top of the page. */
export function back(path: string, kind: "error" | "ok", message: string): never {
  redirect(`${path}?${kind}=${encodeURIComponent(message)}`);
}
