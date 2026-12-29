"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

export function RetryButton() {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  return (
    <button
      type="button"
      onClick={() => startTransition(() => router.refresh())}
      disabled={busy}
      className="app-button munafa-action mt-5 w-full disabled:opacity-70"
    >
      {busy ? "Khul raha hai…" : "Dobara kholein"}
    </button>
  );
}
