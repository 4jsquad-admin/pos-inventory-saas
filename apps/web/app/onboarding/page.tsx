"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "../../lib/supabase/browser";
import { button, Card, ErrorText, field, input } from "../ui";

export default function OnboardingPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    const { error } = await browserClient().rpc("create_organization", {
      org_name: String(form.get("org_name")),
      business_name: String(form.get("business_name")),
      business_pos_mode: String(form.get("business_pos_mode")),
      outlet_name: String(form.get("outlet_name")),
      commissary_name: String(form.get("commissary_name")),
    });
    setBusy(false);
    if (error) return setError(error.message);
    router.replace("/");
    router.refresh();
  }

  return (
    <Card title="Set up your company">
      <p>You can add more businesses, outlets and team members later.</p>
      <form onSubmit={onSubmit}>
        <label style={field}>
          Company name
          <input style={input} name="org_name" required />
        </label>
        <label style={field}>
          First business (for example, your cafe)
          <input style={input} name="business_name" required />
        </label>
        <label style={field}>
          How it sells
          <select style={input} name="business_pos_mode" defaultValue="item">
            <option value="item">Per item (cafe, bakery)</option>
            <option value="combo">Combo meals (fast food)</option>
            <option value="per_head">Per head (buffet)</option>
          </select>
        </label>
        <label style={field}>
          Outlet name
          <input style={input} name="outlet_name" placeholder="Same as the business if left empty" />
        </label>
        <label style={field}>
          Commissary name
          <input style={input} name="commissary_name" defaultValue="Commissary" />
        </label>
        <ErrorText message={error} />
        <button style={button} disabled={busy}>
          {busy ? "Setting up..." : "Create company"}
        </button>
      </form>
    </Card>
  );
}
