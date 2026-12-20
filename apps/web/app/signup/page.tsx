"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { browserClient } from "../../lib/supabase/browser";
import { button, Card, ErrorText, field, input } from "../ui";

function SignupForm() {
  const router = useRouter();
  // Set when they came from an invite link: after signing up they go back to it.
  const nextParam = useSearchParams().get("next") ?? "";
  const next = nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "";
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    const { data, error } = await browserClient().auth.signUp({
      email: String(form.get("email")),
      password: String(form.get("password")),
      options: { data: { full_name: String(form.get("name")) } },
    });
    setBusy(false);
    if (error) return setError(error.message);
    if (!data.session)
      return setNotice(next ? "Check your email to confirm your account, then open your invite link again." : "Check your email to confirm your account, then sign in.");
    router.replace(next || "/onboarding");
    router.refresh();
  }

  return (
    <Card title="Create your account">
      <form onSubmit={onSubmit}>
        <label style={field}>
          Your name
          <input style={input} name="name" autoComplete="name" required />
        </label>
        <label style={field}>
          Email
          <input style={input} name="email" type="email" autoComplete="email" required />
        </label>
        <label style={field}>
          Password (at least 8 characters)
          <input style={input} name="password" type="password" minLength={8} autoComplete="new-password" required />
        </label>
        <ErrorText message={error} />
        {notice ? <p>{notice}</p> : null}
        <button style={button} disabled={busy}>
          {busy ? "Creating..." : "Create account"}
        </button>
      </form>
      <p>
        Already have an account? <Link href={next ? `/login?next=${encodeURIComponent(next)}` : "/login"}>Sign in</Link>
      </p>
    </Card>
  );
}

export default function SignupPage() {
  return (
    <Suspense>
      <SignupForm />
    </Suspense>
  );
}
