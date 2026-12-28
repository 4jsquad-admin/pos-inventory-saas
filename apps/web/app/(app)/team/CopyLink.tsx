"use client";

import { useState } from "react";
import { toast } from "sonner";
import { button, input } from "../../ui";

/** An invite link in a read-only box, with a button that copies it. */
export function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success("Invite link copied. Send it to them by text or chat.");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy. Select the link and copy it yourself.");
    }
  }
  return (
    <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
      <input style={{ ...input, width: 260, fontSize: 13 }} readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Invite link" />
      <button type="button" style={{ ...button, background: "#fff", color: "#111", border: "1px solid #bbb" }} onClick={copy}>
        {copied ? "Copied" : "Copy"}
      </button>
    </span>
  );
}
