import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getLedger, isAllowedVendor } from "@/lib/ledger-view";
import { LedgerView } from "@/components/ledger-view";

export const metadata: Metadata = { title: "Munafa · Khata" };

export default function LedgerPage(props: PageProps<"/ledger/[vendorId]">) {
  return (
    <Suspense fallback={<LedgerSkeleton />}>
      <LedgerContent params={props.params} />
    </Suspense>
  );
}

async function LedgerContent({ params }: { params: Promise<{ vendorId: string }> }) {
  const { vendorId } = await params;
  if (!isAllowedVendor(vendorId)) notFound();

  // "Today" must be worked out per request, never at build time.
  await connection();
  const data = await getLedger(vendorId);
  if (!data) notFound();

  return <LedgerView data={data} />;
}

function LedgerSkeleton() {
  return (
    <main className="mx-auto w-full max-w-md animate-pulse p-4" aria-busy="true">
      <div className="h-10" />
      <div className="mt-4 h-36 rounded-2xl bg-neutral-200 dark:bg-neutral-800" />
      <div className="mt-3 h-20 rounded-2xl bg-neutral-200 dark:bg-neutral-800" />
      <div className="mt-3 h-16 rounded-2xl bg-neutral-200 dark:bg-neutral-800" />
    </main>
  );
}
