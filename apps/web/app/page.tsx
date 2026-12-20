import { redirect } from "next/navigation";
import { serverClient } from "../lib/supabase/server";

export const dynamic = "force-dynamic";

interface Location {
  id: string;
  name: string;
  type: "commissary" | "outlet";
  businesses: { name: string } | null;
}

export default async function Home() {
  const supabase = await serverClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: orgs, error } = await supabase.from("organizations").select("id, name, plan").order("created_at");
  if (error) throw new Error(error.message);
  const org = orgs?.[0];
  if (!org) redirect("/onboarding");

  const { data: locations } = await supabase
    .from("locations")
    .select("id, name, type, businesses(name)")
    .eq("organization_id", org.id)
    .order("type")
    .returns<Location[]>();

  return (
    <main style={{ maxWidth: 720, margin: "0 auto" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h1>{org.name}</h1>
        <form action="/auth/signout" method="post">
          <button type="submit">Sign out</button>
        </form>
      </header>
      <p>
        Signed in as {user.email}. Plan: {org.plan}.
      </p>
      <h2>Locations</h2>
      <ul>
        {(locations ?? []).map((l) => (
          <li key={l.id}>
            {l.name} ({l.type === "commissary" ? "commissary" : `outlet of ${l.businesses?.name ?? "a business"}`})
          </li>
        ))}
      </ul>
      <p>Next modules: items, commissary stock and production, dispatch, outlet POS, customer accounts.</p>
    </main>
  );
}
