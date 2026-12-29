import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { HomeView } from "@/components/home-view";
import { RetryButton } from "@/components/retry-button";
import { ScreenHeader } from "@/components/screen-header";
import { DEMO_VENDOR_ID } from "@/lib/ledger";
import { getLedger, type LedgerData } from "@/lib/ledger-view";

export const metadata: Metadata = { title: "Aaj" };

export default function AajPage() {
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <Home />
    </Suspense>
  );
}

async function Home() {
  // "Today" must be worked out per request, never at build time.
  await connection();
  let data: LedgerData | null = null;
  try {
    data = await getLedger(DEMO_VENDOR_ID);
  } catch (error) {
    // Log metadata only.
    console.error(JSON.stringify({ route: "/aaj", event: "ledger_failed", type: error instanceof Error ? error.name : typeof error }));
  }
  if (data) return <HomeView data={data} />;
  return (
    <>
      <ScreenHeader />
      <main className="app-main app-column pt-6">
        <h1 className="munafa-title">Hisaab nahi khul paya</h1>
        <p className="munafa-body mt-2 text-muted">Internet dekh kar dobara koshish kijiye.</p>
        <RetryButton />
      </main>
    </>
  );
}

function HomeSkeleton() {
  return (
    <div aria-busy="true">
      <ScreenHeader>
        <div className="h-[196px]" />
      </ScreenHeader>
      <div className="app-column animate-pulse pt-5 motion-reduce:animate-none">
        <div className="h-36 rounded-[var(--munafa-corner)] bg-mint" />
        <div className="mt-6 h-40 rounded-[var(--munafa-corner)] bg-mint" />
      </div>
    </div>
  );
}
