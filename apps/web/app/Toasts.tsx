"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { toast, Toaster } from "sonner";

// Error toasts still on screen, so a later save can clear them without touching anything else.
const openErrors = new Set<string>();

/** The one place toasts appear: top right, black and white to match the rest of the app. */
export function AppToaster() {
  return (
    <Toaster
      position="top-right"
      closeButton
      toastOptions={{ style: { fontFamily: "system-ui, sans-serif", fontSize: 15, borderRadius: 8 } }}
    />
  );
}

/**
 * Shows a page's "?ok=" or "?error=" message as a toast, then drops it from the address so a
 * refresh or a shared link doesn't show it again. Saved messages fade after a few seconds;
 * errors stay until closed, so they aren't missed. "?at=<id>" scrolls back to that part of the
 * page, so a save doesn't lose your place.
 */
export function FlashToast({ error, ok }: { error?: string; ok?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  useEffect(() => {
    if (!error && !ok) return;
    const at = params.get("at");
    if (at) document.getElementById(at)?.scrollIntoView({ block: "start" });
    // The id keeps a message from showing twice when React runs effects twice in development.
    if (error) {
      const id = `error:${error}`;
      openErrors.add(id);
      toast.error(error, { id, duration: Infinity, onDismiss: () => openErrors.delete(id) });
    } else if (ok) {
      // A save means earlier errors were dealt with, so clear those (and only those) away.
      for (const id of openErrors) toast.dismiss(id);
      openErrors.clear();
      toast.success(ok, { id: `ok:${ok}`, duration: 3500 });
    }
    const rest = new URLSearchParams(params.toString());
    rest.delete("ok");
    rest.delete("error");
    rest.delete("at");
    const query = rest.toString();
    router.replace(`${pathname}${query ? `?${query}` : ""}${window.location.hash}`, { scroll: false });
  }, [error, ok, params, pathname, router]);

  return null;
}
