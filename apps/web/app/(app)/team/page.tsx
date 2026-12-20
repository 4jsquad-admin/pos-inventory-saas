import Link from "next/link";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { orgContext, text, type Role } from "../../../lib/org";
import { Modal } from "../../Modal";
import { actionCell, actions, button, cell, Flash, formActions, formBox, input, lastRow, table, withQuery } from "../../ui";
import { CopyLink } from "./CopyLink";

export const dynamic = "force-dynamic";

// What each role is for, in the order they're offered.
const ROLES: { value: Role; label: string; hint: string }[] = [
  { value: "owner", label: "Owner", hint: "Everything, including other owners" },
  { value: "admin", label: "Admin", hint: "Everything except changing owners" },
  { value: "outlet_manager", label: "Outlet manager", hint: "Runs an outlet: menu, discounts, voids, deliveries" },
  { value: "commissary_manager", label: "Commissary manager", hint: "Receiving, production and dispatch" },
  { value: "cashier", label: "Cashier", hint: "The till only" },
  { value: "sales", label: "Sales", hint: "Wholesale customers and orders" },
  { value: "collector", label: "Collector", hint: "Collections and payments" },
];
const roleLabel = (r: string) => ROLES.find((x) => x.value === r)?.label ?? r;

interface Member {
  user_id: string;
  email: string | null;
  role: Role;
  joined_at: string;
  is_you: boolean;
}

interface Invite {
  id: string;
  email: string;
  role: Role;
  token: string;
  expires_at: string;
}

const day = (iso: string) => new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", year: "numeric" }).format(new Date(iso));

function back(kind: "ok" | "error", message: string, extra: Record<string, string> = {}): never {
  redirect(withQuery("/team", { ...extra, [kind]: message }));
}

async function changeRole(form: FormData) {
  "use server";
  const { supabase, org } = await orgContext();
  const { error } = await supabase.rpc("set_member_role", { p_org: org.id, p_user: text(form, "user"), p_role: text(form, "role") });
  if (error) back("error", error.message);
  revalidatePath("/team");
  back("ok", `${text(form, "email")} is now ${roleLabel(text(form, "role"))}.`);
}

async function removeMember(form: FormData) {
  "use server";
  const { supabase, org } = await orgContext();
  const { error } = await supabase.rpc("remove_member", { p_org: org.id, p_user: text(form, "user") });
  if (error) back("error", error.message);
  revalidatePath("/team");
  back("ok", `${text(form, "email")} was removed from the team.`);
}

async function invite(form: FormData) {
  "use server";
  const { supabase, org } = await orgContext();
  const email = text(form, "email").toLowerCase();
  const role = text(form, "role");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) back("error", "Enter a valid email address.");
  const { error } = await supabase.from("organization_invites").insert({ organization_id: org.id, email, role });
  if (error) {
    if (error.code === "23505") back("error", `There's already an open invite for ${email}. Copy its link below, or withdraw it first.`);
    back("error", error.code === "42501" ? "Only owners and admins can invite people." : error.message);
  }
  revalidatePath("/team");
  back("ok", `Invite for ${email} is ready. Copy its link below and send it to them.`);
}

async function withdraw(form: FormData) {
  "use server";
  const { supabase } = await orgContext();
  const { error } = await supabase.from("organization_invites").delete().eq("id", text(form, "invite"));
  if (error) back("error", error.message);
  revalidatePath("/team");
  back("ok", "Invite withdrawn. Its link no longer works.");
}

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string; remove?: string }> }) {
  const { supabase, org, role } = await orgContext();
  const params = await searchParams;
  if (role !== "owner" && role !== "admin") {
    return (
      <main>
        <h1>Team</h1>
        <p>Only owners and admins can manage the team.</p>
      </main>
    );
  }

  const [{ data: memberRows, error: e1 }, { data: inviteRows, error: e2 }] = await Promise.all([
    supabase.rpc("team_members", { p_org: org.id }),
    supabase
      .from("organization_invites")
      .select("id, email, role, token, expires_at")
      .eq("organization_id", org.id)
      .is("accepted_at", null)
      .order("created_at", { ascending: false }),
  ]);
  if (e1 || e2) throw new Error((e1 ?? e2)!.message);
  const members = (memberRows ?? []) as Member[];
  const invites = (inviteRows ?? []) as Invite[];

  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
  const isOwner = role === "owner";
  // Who this user may change: not themselves, and owners only if they are an owner.
  const canEdit = (m: Member) => !m.is_you && (isOwner || m.role !== "owner");
  const offered = ROLES.filter((r) => isOwner || r.value !== "owner");
  const removing = members.find((m) => m.user_id === params.remove && canEdit(m));
  const now = Date.now();

  return (
    <main>
      <Flash error={params.error} ok={params.ok} />
      <h1>Team</h1>
      <p style={{ color: "#555" }}>
        Everyone who can sign in to {org.name}. Give each person their own invite so the activity log shows who did what.
      </p>

      <h2>Members</h2>
      <table style={table}>
        <thead>
          <tr>
            <th style={cell}>Email</th>
            <th style={cell}>Role</th>
            <th style={cell}>Joined</th>
            <th style={cell} />
          </tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.user_id}>
              <td style={cell}>
                {m.email ?? "Unknown user"}
                {m.is_you ? <span style={{ color: "#666" }}> (you)</span> : null}
              </td>
              <td style={cell}>
                {canEdit(m) ? (
                  <form action={changeRole} style={{ display: "flex", gap: 8 }}>
                    <input type="hidden" name="user" value={m.user_id} />
                    <input type="hidden" name="email" value={m.email ?? ""} />
                    <select style={input} name="role" defaultValue={m.role} aria-label={`Role for ${m.email}`}>
                      {offered.map((r) => (
                        <option key={r.value} value={r.value}>{r.label}</option>
                      ))}
                    </select>
                    <button style={{ ...button, background: "#fff", color: "#111", border: "1px solid #bbb" }}>Save</button>
                  </form>
                ) : (
                  roleLabel(m.role)
                )}
              </td>
              <td style={cell}>{day(m.joined_at)}</td>
              <td style={actionCell}>
                {canEdit(m) ? (
                  <div style={actions}>
                    <Link href={withQuery("/team", { remove: m.user_id })} scroll={false} style={{ ...button, background: "#fff", color: "#b00020", border: "1px solid #b00020", textDecoration: "none" }}>
                      Remove
                    </Link>
                  </div>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Invite someone</h2>
      <p style={{ color: "#555", marginTop: 0 }}>
        You&apos;ll get a link to send them by text or chat. They sign up with this email, open the link and join with the role you
        pick. Links work for 7 days.
      </p>
      <form action={invite} style={formBox}>
        <div style={lastRow}>
          <label style={{ display: "grid", gap: 4, marginBottom: 12 }}>
            Email
            <input style={{ ...input, width: 280 }} type="email" name="email" required placeholder="name@example.com" />
          </label>
          <label style={{ display: "grid", gap: 4, marginBottom: 12 }}>
            Role
            <select style={input} name="role" defaultValue="cashier">
              {ROLES.filter((r) => r.value !== "owner").map((r) => (
                <option key={r.value} value={r.value}>{r.label}: {r.hint}</option>
              ))}
            </select>
          </label>
        </div>
        <div style={formActions}>
          <button style={button}>Create invite</button>
        </div>
      </form>

      <h2>Open invites</h2>
      <table style={table}>
        <thead>
          <tr>
            <th style={cell}>Email</th>
            <th style={cell}>Role</th>
            <th style={cell}>Expires</th>
            <th style={cell}>Link to send</th>
            <th style={cell} />
          </tr>
        </thead>
        <tbody>
          {invites.map((i) => {
            const expired = Date.parse(i.expires_at) < now;
            return (
              <tr key={i.id}>
                <td style={cell}>{i.email}</td>
                <td style={cell}>{roleLabel(i.role)}</td>
                <td style={cell}>{expired ? <span style={{ color: "#b00020" }}>Expired</span> : day(i.expires_at)}</td>
                <td style={cell}>{expired ? <span style={{ color: "#666" }}>Withdraw it and invite again</span> : <CopyLink url={`${origin}/invite/${i.token}`} />}</td>
                <td style={actionCell}>
                  <form action={withdraw} style={actions}>
                    <input type="hidden" name="invite" value={i.id} />
                    <button style={{ ...button, background: "#777" }}>Withdraw</button>
                  </form>
                </td>
              </tr>
            );
          })}
          {invites.length === 0 ? <tr><td style={cell} colSpan={5}>No open invites.</td></tr> : null}
        </tbody>
      </table>

      {removing ? (
        <Modal title={`Remove ${removing.email ?? "this person"}?`} closeHref="/team">
          <p>They&apos;ll lose access right away. Their past sales and changes stay in the activity log. You can invite them again later.</p>
          <form action={removeMember} style={formActions}>
            <input type="hidden" name="user" value={removing.user_id} />
            <input type="hidden" name="email" value={removing.email ?? ""} />
            <Link href="/team" scroll={false} style={{ ...button, background: "#fff", color: "#111", border: "1px solid #bbb", textDecoration: "none" }}>
              Cancel
            </Link>
            <button style={{ ...button, background: "#b00020" }}>Remove</button>
          </form>
        </Modal>
      ) : null}
    </main>
  );
}
