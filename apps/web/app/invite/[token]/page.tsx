"use client";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { browserClient } from "../../../lib/supabase/browser";
import { button, Card, ErrorText } from "../../ui";

const ROLE_NAMES: Record<string, string> = {
  admin: "Admin",
  outlet_manager: "Outlet manager",
  commissary_manager: "Commissary manager",
  cashier: "Cashier",
  sales: "Sales",
  collector: "Collector",
};

interface Preview {
  organization_name: string;
  role: string;
  email: string;
  status: "open" | "used" | "expired";
}

export default function AcceptInvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Preview | null | undefined>(undefined);

  useEffect(() => {
    browserClient()
      .rpc("invite_preview", { invite_token: token })
      .then(({ data }) => setPreview(((data as Preview[] | null) ?? [])[0] ?? null));
  }, [token]);

  async function accept() {
    setBusy(true);
    setError(null);
    const { error } = await browserClient().rpc("accept_invite", { invite_token: token });
    setBusy(false);
    if (error) return setError(error.message);
    router.replace("/");
    router.refresh();
  }

  if (preview === undefined) return <Card title="Join your team"><p>Checking your invite…</p></Card>;
  if (preview === null || preview.status !== "open") {
    return (
      <Card title="This invite can't be used">
        <p>
          {preview?.status === "used" ? "It has already been accepted." : preview?.status === "expired" ? "It has expired." : "The link isn't valid."} Ask
          whoever invited you for a new link.
        </p>
      </Card>
    );
  }
  return (
    <Card title={`Join ${preview.organization_name}`}>
      <p>
        You&apos;ve been invited as <strong>{ROLE_NAMES[preview.role] ?? preview.role}</strong>. The invite is for{" "}
        <strong>{preview.email}</strong>, so sign in with that email.
      </p>
      <ErrorText message={error} />
      <button style={button} onClick={accept} disabled={busy}>
        {busy ? "Joining..." : "Accept invite"}
      </button>
    </Card>
  );
}
