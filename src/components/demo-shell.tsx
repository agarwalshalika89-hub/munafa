"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import type { LedgerData } from "@/lib/ledger-view";
import { DemoChat } from "./demo-chat";
import { LedgerView } from "./ledger-view";

const WIDE_QUERY = "(min-width: 901px)";
const HIGHLIGHT_MS = 2000;
const NO_IDS: ReadonlySet<string> = new Set();

function subscribeWide(listener: () => void) {
  const mq = window.matchMedia(WIDE_QUERY);
  mq.addEventListener("change", listener);
  return () => mq.removeEventListener("change", listener);
}
const readWide = () => window.matchMedia(WIDE_QUERY).matches;

/**
 * "Try Munafa": the chat and the demo vendor's ledger. Side by side above
 * 900px; on phones the chat is full screen and the ledger opens as a sheet.
 */
export function DemoShell({ vendorId, ledger }: { vendorId: string; ledger: LedgerData | null }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const wide = useSyncExternalStore(subscribeWide, readWide, () => false);
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const ledgerRef = useRef<HTMLElement>(null);

  // Entry ids from before a save. When fresh ledger data arrives, any id not
  // in this set is a new entry and gets highlighted.
  const [baseline, setBaseline] = useState<ReadonlySet<string> | null>(null);
  const [highlightIds, setHighlightIds] = useState<ReadonlySet<string>>(NO_IDS);
  const [seenLedger, setSeenLedger] = useState(ledger);
  if (ledger !== seenLedger) {
    setSeenLedger(ledger);
    if (baseline && ledger) {
      setHighlightIds(new Set(ledger.entries.map((e) => e.id).filter((id) => !baseline.has(id))));
      setBaseline(null);
    }
  }

  // Start the 2-second highlight once the ledger is on screen (on phones, when the sheet opens).
  const ledgerVisible = wide || ledgerOpen;
  useEffect(() => {
    if (highlightIds.size === 0 || !ledgerVisible) return;
    // Bring the first new entry into view so the highlight is seen.
    const first = [...(ledgerRef.current?.querySelectorAll<HTMLElement>("[data-entry-id]") ?? [])].find((el) =>
      highlightIds.has(el.dataset.entryId ?? ""),
    );
    first?.scrollIntoView({ block: "center", behavior: "smooth" });
    const timer = setTimeout(() => setHighlightIds(NO_IDS), HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [highlightIds, ledgerVisible]);

  function refreshLedger(highlightNew: boolean) {
    setBaseline(highlightNew && ledger ? new Set(ledger.entries.map((e) => e.id)) : null);
    setHighlightIds(NO_IDS);
    startTransition(() => router.refresh());
  }

  return (
    <div className="flex h-dvh flex-col bg-[#efeae2] text-neutral-900">
      <header className="shrink-0 bg-[#008069] px-4 py-3 text-white">
        <h1 className="text-lg font-bold leading-tight">Try Munafa</h1>
        <p className="text-sm leading-snug text-white/90">
          Munafa turns a vendor&apos;s 20-second voice note into today&apos;s profit. Try it as Raju, a chaat vendor in Noida.
        </p>
      </header>

      <div className="flex min-h-0 flex-1">
        <section className="flex min-h-0 w-full flex-col min-[901px]:w-[440px] min-[901px]:shrink-0 min-[901px]:border-r min-[901px]:border-neutral-300">
          <button
            type="button"
            onClick={() => setLedgerOpen(true)}
            className="mx-3 mt-3 flex h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-white text-base font-semibold text-[#008069] shadow-sm active:bg-neutral-100 min-[901px]:hidden"
          >
            📒 Raju ka khata dekho
            {highlightIds.size > 0 && <span className="h-2.5 w-2.5 rounded-full bg-green-600" aria-label="naya" />}
          </button>
          <DemoChat
            vendorId={vendorId}
            onSaved={() => refreshLedger(true)}
            onReset={() => refreshLedger(false)}
          />
        </section>

        <section
          ref={ledgerRef}
          aria-label="Raju ka khata"
          className={`${
            ledgerOpen ? "fixed inset-0 z-40 flex" : "hidden"
          } flex-col overflow-y-auto bg-neutral-50 min-[901px]:static min-[901px]:z-auto min-[901px]:flex min-[901px]:flex-1`}
        >
          <div className="sticky top-0 z-10 flex shrink-0 items-center bg-[#008069] px-2 py-1 min-[901px]:hidden">
            <button
              type="button"
              onClick={() => setLedgerOpen(false)}
              className="h-12 px-3 text-base font-semibold text-white"
            >
              ← Chat
            </button>
          </div>
          {ledger ? (
            <LedgerView data={ledger} embedded highlightIds={highlightIds} />
          ) : (
            <p className="mx-auto mt-16 max-w-xs text-center text-lg text-neutral-600">
              Khata abhi load nahi ho paya. Thodi der mein page reload kijiye.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
