import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { DemoShell } from "@/components/demo-shell";
import { DEMO_VENDOR_ID } from "@/lib/ledger";
import { getLedger, type LedgerData } from "@/lib/ledger-view";

export const metadata: Metadata = {
  title: "Try Munafa",
  description: "Munafa turns a vendor's 20-second voice note into today's profit. Try it as Raju, a chaat vendor in Noida.",
};

export default function Home() {
  return (
    <Suspense fallback={<DemoSkeleton />}>
      <DemoContent />
    </Suspense>
  );
}

async function DemoContent() {
  // "Today" must be worked out per request, never at build time.
  await connection();
  let ledger: LedgerData | null = null;
  try {
    ledger = await getLedger(DEMO_VENDOR_ID);
  } catch (error) {
    // The chat still works without the ledger panel. Log metadata only.
    console.error(JSON.stringify({ route: "/", event: "ledger_failed", type: error instanceof Error ? error.name : typeof error }));
  }
  return <DemoShell vendorId={DEMO_VENDOR_ID} ledger={ledger} />;
}

function DemoSkeleton() {
  return (
    <div className="flex h-dvh flex-col" aria-busy="true">
      <div className="h-16 bg-[#008069]" />
      <div className="flex-1 animate-pulse bg-[#efeae2]" />
    </div>
  );
}
