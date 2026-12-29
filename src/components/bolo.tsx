"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, use, useCallback, useMemo, useRef, useState } from "react";
import { DEMO_VENDOR_ID } from "@/lib/ledger";
import { DemoChat } from "./demo-chat";

type MicState = { recording: boolean; disabled: boolean };

/** How the chat hands its recorder to a mic button outside it. */
export type MicControl = {
  /** Give the button a way to start and stop recording. Returns the detach function. */
  attach: (toggle: () => void) => () => void;
  report: (state: MicState) => void;
};

type Bolo = MicState & { press: () => void; control: MicControl };

const IDLE: MicState = { recording: false, disabled: false };
const BoloContext = createContext<Bolo | null>(null);

export function useBolo(): Bolo {
  const bolo = use(BoloContext);
  if (!bolo) throw new Error("useBolo needs BoloProvider");
  return bolo;
}

/**
 * Connects the gold mic in the bottom bar to the voice flow on /bolo. From any
 * other tab, a press opens /bolo and recording starts once the chat is there.
 * Opening /bolo by its address never turns the mic on.
 */
export function BoloProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const onBolo = usePathname() === "/bolo";
  const [state, setState] = useState(IDLE);
  const toggle = useRef<(() => void) | null>(null);
  const startOnOpen = useRef(false);

  const attach = useCallback((fn: () => void) => {
    toggle.current = fn;
    if (startOnOpen.current) {
      startOnOpen.current = false;
      fn();
    }
    return () => {
      if (toggle.current === fn) toggle.current = null;
      setState(IDLE);
    };
  }, []);

  const press = useCallback(() => {
    if (onBolo && toggle.current) {
      toggle.current();
      return;
    }
    startOnOpen.current = true;
    router.push("/bolo");
  }, [onBolo, router]);

  const value = useMemo(() => ({ ...state, press, control: { attach, report: setState } }), [state, press, attach]);
  return <BoloContext value={value}>{children}</BoloContext>;
}

/** The existing chat and voice flow, recording with the bar's gold mic. */
export function BoloChat() {
  const router = useRouter();
  const { control } = useBolo();
  // After a save or a reset, the other tabs must read the database again.
  const refresh = () => router.refresh();
  return <DemoChat vendorId={DEMO_VENDOR_ID} onSaved={refresh} onReset={refresh} mic={control} />;
}
