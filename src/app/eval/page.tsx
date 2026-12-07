import type { Metadata } from "next";
import { EVAL_CASES } from "@/lib/eval-cases";
import { EvalRunner } from "./eval-runner";

export const metadata: Metadata = {
  title: "Munafa · AI eval",
  robots: { index: false, follow: false },
};

export default function EvalPage() {
  return (
    <EvalRunner
      cases={EVAL_CASES.map(({ id, message, clarifications, note }) => ({
        id,
        message,
        clarifications: clarifications ?? [],
        note: note ?? null,
      }))}
    />
  );
}
