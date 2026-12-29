"use client";

import { useEffect, useSyncExternalStore } from "react";
import { speakHindi, speechSupported } from "@/lib/speech-hi";
import { BrandIcon } from "./brand-icon";

const noopSubscribe = () => () => {};

/** Reads `text` (Devanagari) aloud with the browser's Hindi voice. Hidden where the browser can't speak. */
export function SunoButton({ text }: { text: string }) {
  const canSpeak = useSyncExternalStore(noopSubscribe, speechSupported, () => true);

  // Stop talking when the vendor leaves Home, so Bolo doesn't record it.
  useEffect(
    () => () => {
      if (speechSupported()) window.speechSynthesis.cancel();
    },
    [],
  );

  if (!canSpeak) return null;
  return (
    <button
      type="button"
      onClick={() => speakHindi(text)}
      className="munafa-action mt-2 flex min-h-[var(--munafa-button)] touch-manipulation items-center gap-2 rounded-[var(--munafa-corner)] bg-white/15 px-4 text-white hover:bg-pressed active:bg-pressed"
    >
      <BrandIcon name="listen" />
      Suno
    </button>
  );
}
