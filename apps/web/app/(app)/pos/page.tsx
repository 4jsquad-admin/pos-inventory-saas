import Link from "next/link";
import { orgContext } from "../../../lib/org";
import { friendly } from "../../../lib/stock";
import { BrandMark, row } from "../../ui";
import { Till } from "./Till";
import type { MenuRow } from "./types";

export const dynamic = "force-dynamic";

export default async function PosPage({ searchParams }: { searchParams: Promise<{ location?: string }> }) {
  const { supabase, locations } = await orgContext();
  const params = await searchParams;
  const outlets = locations.filter((l) => l.type === "outlet");
  const outlet = outlets.find((l) => l.id === params.location) ?? outlets[0];
  if (!outlet) return <main><h1>POS</h1><p>Add an outlet first.</p></main>;

  const { data, error } = await supabase.rpc("pos_menu", { p_location: outlet.id });

  return (
    <main>
      <div style={{ ...row, justifyContent: "space-between", alignItems: "center", margin: "20px 0" }}>
        <BrandMark name={outlet.name} />
        <p style={row}>
          {outlets.map((l) =>
            l.id === outlet.id ? <strong key={l.id}>{l.name}</strong> : <Link key={l.id} href={`/pos?location=${l.id}`}>{l.name}</Link>,
          )}
        </p>
      </div>
      {error ? (
        <p style={{ color: "#b00020" }}>{friendly(error)}</p>
      ) : (
        <Till key={outlet.id} locationId={outlet.id} menu={(data ?? []) as MenuRow[]} />
      )}
      <p style={{ fontSize: 13, color: "#666" }}>
        Sales are saved as numbered order slips, not official receipts, until the BIR receipt rules are confirmed.
      </p>
    </main>
  );
}
