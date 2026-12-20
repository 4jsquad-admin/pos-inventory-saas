"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { browserClient } from "../../lib/supabase/browser";
import { button, Card, ErrorText, field, input } from "../ui";

function LoginForm() {
  const router = useRouter();
  const next = useSearchParams().get("next") ?? "/";
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    const { error } = await browserClient().auth.signInWithPassword({
      email: String(form.get("email")),
      password: String(form.get("password")),
    });
    setBusy(false);
    if (error) return setError(error.message);
    router.replace(next.startsWith("/") ? next : "/");
    router.refresh();
  }

  return (
    <Card title="Sign in">
      <form onSubmit={onSubmit}>
        <label style={field}>
          Email
          <input style={input} name="email" type="email" autoComplete="email" required />
        </label>
        <label style={field}>
          Password
          <input style={input} name="password" type="password" autoComplete="current-password" required />
        </label>
        <ErrorText message={error} />
        <button style={button} disabled={busy}>
          {busy ? "Signing in..." : "Sign in"}
        </button>
      </form>
      <p>
        New here? <Link href={next === "/" ? "/signup" : `/signup?next=${encodeURIComponent(next)}`}>Create an account</Link>
      </p>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
