"use client";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { browserClient } from "../../../lib/supabase/browser";
import { button, Card, ErrorText } from "../../ui";

export default function AcceptInvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function accept() {
    setBusy(true);
    setError(null);
    const { error } = await browserClient().rpc("accept_invite", { invite_token: token });
    setBusy(false);
    if (error) return setError(error.message);
    router.replace("/");
    router.refresh();
  }

  return (
    <Card title="Join your team">
      <p>Accept this invite to get access with the role your admin chose.</p>
      <ErrorText message={error} />
      <button style={button} onClick={accept} disabled={busy}>
        {busy ? "Joining..." : "Accept invite"}
      </button>
    </Card>
  );
}
