"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ExtractedEntry } from "@/lib/ledger";
import type { Summary } from "@/lib/save";
import { speakHindi, speechSupported, summaryToHindiSpeech } from "@/lib/speech-hi";
import { T, entryLabel, noopSubscribe, rs, udhaarNote } from "./ledger-view";

const MAX_TEXT_LENGTH = 1000;
const GREETING = "Namaste Raju! Aaj ka hisaab bhejiye.";
const FAILED = "Kuch gadbad hui, dobara bhejiye";
const NOTHING_TODAY = "Theek hai, aaj koi entry nahi";
const TOO_LONG = "Sandesh bahut lamba ho gaya. Chhota karke dobara bhejiye.";

const SAMPLES = [
  {
    label: "Normal din",
    caption: "A normal day",
    text: "aaj aloo 280 ka liya, tel 110, dhaniya pudina 40, auto 50. bikri 1400 hui",
  },
  {
    label: "Udhaar wala din",
    caption: "A day with udhaar",
    text: "bikri 1250, aloo 300, tel 120. Gupta ji ko 150 ka udhaar diya, Sharma ji ne 100 lauta diya",
  },
  {
    label: "Kharab maal wala din",
    caption: "A day with wastage",
    text: "aloo 320, tel 115, auto 60, bikri 1100. baarish mein 2 kilo aloo kharab ho gaya, 30 ka",
  },
] as const;

type Message =
  | { id: number; kind: "sent"; text: string }
  | { id: number; kind: "received"; text: string; sub?: string; speech?: string }
  | { id: number; kind: "readback"; transcript: string; entries: ExtractedEntry[] };

/** A message before it gets an id. */
type NewMessage = Message extends infer M ? (M extends Message ? Omit<M, "id"> : never) : never;

type StepAResponse = {
  transcript: string;
  entries: ExtractedEntry[];
  needs_clarification: boolean;
  question: string | null;
};

type StepBResponse = { reply_hi: string; reply_en: string; summary: Summary };

let nextId = 1;
const greeting = (): Message[] => [{ id: nextId++, kind: "received", text: GREETING }];

export function DemoChat({
  vendorId,
  onSaved,
  onReset,
}: {
  vendorId: string;
  /** Called after entries are saved, so the ledger can refresh. */
  onSaved: () => void;
  /** Called after the demo data is reset. */
  onReset: () => void;
}) {
  const [messages, setMessages] = useState<Message[]>(greeting);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [resetting, setResetting] = useState(false);
  // The text so far when Claude asked a question; the answer is sent with it.
  const [pending, setPending] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const add = (m: NewMessage) => setMessages((ms) => [...ms, { ...m, id: nextId++ }]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);

  async function post(fields: Record<string, string>): Promise<unknown> {
    const form = new FormData();
    form.set("vendor_id", vendorId);
    form.set("channel", "web_demo");
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    const res = await fetch("/api/voice", { method: "POST", body: form });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async function send(raw: string) {
    const text = raw.trim();
    if (!text || busy) return;
    const full = pending ? `${pending}. ${text}` : text;
    if (full.length > MAX_TEXT_LENGTH) {
      setInput(text);
      add({ kind: "received", text: TOO_LONG });
      return;
    }

    add({ kind: "sent", text });
    setInput("");
    setBusy(true);
    try {
      const data = (await post({ text: full })) as StepAResponse;
      if (data.needs_clarification) {
        setPending(data.transcript || full);
        add({ kind: "received", text: data.question || "Aaj kya becha ya khareeda?" });
      } else if (data.entries.length === 0) {
        // The vendor said nothing happened today: nothing to confirm or save.
        setPending(null);
        add({ kind: "received", text: NOTHING_TODAY });
      } else {
        setPending(null);
        add({ kind: "readback", transcript: data.transcript || full, entries: data.entries });
      }
    } catch {
      setInput(text);
      add({ kind: "received", text: FAILED });
    } finally {
      setBusy(false);
    }
  }

  async function confirm(transcript: string, entries: ExtractedEntry[]): Promise<boolean> {
    setBusy(true);
    try {
      const data = (await post({ confirm: "true", transcript, entries: JSON.stringify(entries) })) as StepBResponse;
      add({ kind: "received", text: data.reply_hi, sub: data.reply_en, speech: summaryToHindiSpeech(data.summary) });
      onSaved();
      return true;
    } catch {
      add({ kind: "received", text: FAILED });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    if (resetting || busy) return;
    setResetting(true);
    try {
      const res = await fetch("/api/demo/reset", { method: "POST" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setMessages(greeting());
      setPending(null);
      setInput("");
      onReset();
    } catch {
      add({ kind: "received", text: FAILED });
    } finally {
      setResetting(false);
    }
  }

  const lastReadback = [...messages].reverse().find((m) => m.kind === "readback")?.id;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={scrollRef} className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-3" aria-live="polite">
        {messages.map((m) =>
          m.kind === "sent" ? (
            <Bubble key={m.id} side="sent">
              <p className="whitespace-pre-wrap break-words text-base">{m.text}</p>
            </Bubble>
          ) : m.kind === "received" ? (
            <Bubble key={m.id} side="received">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="whitespace-pre-wrap break-words text-base">{m.text}</p>
                  {m.sub && <p className="mt-1 text-sm text-neutral-500">{m.sub}</p>}
                </div>
                {m.speech && <SpeakButton text={m.speech} />}
              </div>
            </Bubble>
          ) : (
            <ReadBack
              key={m.id}
              entries={m.entries}
              active={m.id === lastReadback && !busy}
              onConfirm={(entries) => confirm(m.transcript, entries)}
            />
          ),
        )}
        {busy && <Typing />}
      </div>

      <div className="shrink-0 border-t border-neutral-300 bg-[#f0f2f5] px-3 pb-2 pt-2">
        <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-2">
          {SAMPLES.map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={() => void send(s.text)}
              disabled={busy}
              className="flex shrink-0 flex-col items-start rounded-2xl border border-[#008069]/30 bg-white px-3 py-1.5 text-left shadow-sm active:bg-neutral-100 disabled:opacity-50"
            >
              <span className="text-sm font-semibold text-[#008069]">{s.label}</span>
              <span className="text-xs text-neutral-500">{s.caption}</span>
            </button>
          ))}
        </div>

        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send(input);
          }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={MAX_TEXT_LENGTH}
            placeholder={pending ? "Jawab likhiye…" : "Aaj ka hisaab likhiye…"}
            aria-label="Message"
            className="h-12 min-w-0 flex-1 rounded-full border border-neutral-300 bg-white px-4 text-base"
          />
          {/* Voice notes are the next step: switch on with enabled and onRecord. */}
          <MicButton enabled={false} hintId="mic-hint" />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            aria-label="Bhejo"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#008069] text-white disabled:opacity-50"
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden="true">
              <path d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12.6 2-12.6 2z" />
            </svg>
          </button>
        </form>
        <p id="mic-hint" className="mt-1 text-right text-xs text-neutral-500">
          🎤 Voice note jald aa raha hai
        </p>

        <div className="mt-1 flex flex-col items-center gap-0.5 text-center">
          <button
            type="button"
            onClick={() => void reset()}
            disabled={resetting || busy}
            className="text-sm text-[#008069] underline disabled:opacity-50"
          >
            {resetting ? "Reset ho raha hai…" : "Demo reset karo"}
          </button>
          <p className="text-xs text-neutral-500">This is a demo. Real vendors use Munafa on WhatsApp.</p>
        </div>
      </div>
    </div>
  );
}

function Bubble({ side, children }: { side: "sent" | "received"; children: React.ReactNode }) {
  return (
    <div className={`flex ${side === "sent" ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[85%] rounded-lg px-3 py-2 shadow-sm ${
          side === "sent" ? "rounded-tr-none bg-[#d9fdd3]" : "rounded-tl-none bg-white"
        }`}
      >
        {children}
      </div>
    </div>
  );
}

function Typing() {
  return (
    <Bubble side="received">
      <span className="flex h-6 items-center gap-1" aria-label="Likh rahe hain">
        {[0, 150, 300].map((delay) => (
          <span key={delay} className="h-2 w-2 animate-bounce rounded-full bg-neutral-400" style={{ animationDelay: `${delay}ms` }} />
        ))}
      </span>
    </Bubble>
  );
}

function SpeakButton({ text }: { text: string }) {
  const canSpeak = useSyncExternalStore(noopSubscribe, speechSupported, () => false);
  if (!canSpeak) return null;
  return (
    <button
      type="button"
      onClick={() => speakHindi(text)}
      aria-label="Sunao"
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-xl active:bg-neutral-200"
    >
      🔊
    </button>
  );
}

/** Shown but off until voice notes are built. */
function MicButton({ enabled, hintId, onRecord }: { enabled: boolean; hintId: string; onRecord?: () => void }) {
  return (
    <button
      type="button"
      onClick={onRecord}
      disabled={!enabled}
      aria-label="Voice note"
      aria-describedby={hintId}
      title={enabled ? "Voice note" : "Voice note jald aa raha hai"}
      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-neutral-300 text-neutral-500 disabled:cursor-not-allowed"
    >
      <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      </svg>
    </button>
  );
}

const t = T.hi;

/** What kind of entry this is, in a few words, for the read-back card. */
function entryNote(e: ExtractedEntry): string | null {
  const qty = e.quantity !== null ? `${e.quantity}${e.unit ? ` ${e.unit}` : ""}` : null;
  const udhaar = udhaarNote(e, t);
  let kind: string | null;
  if (udhaar) kind = udhaar;
  else if (!e.item) kind = null; // the label already says Bikri, Maal, ...
  else if (e.type === "sale") kind = t.sale;
  else if (e.type === "stock_purchase") kind = t.stock;
  else if (e.type === "running_cost") kind = t.running;
  else kind = t.wastage;
  return [kind, qty].filter(Boolean).join(" · ") || null;
}

const AMOUNT_COLOR: Record<string, string> = {
  sale: "text-green-700",
  stock_purchase: "text-red-600",
  running_cost: "text-red-600",
  wastage: "text-amber-700",
};

function ReadBack({
  entries,
  active,
  onConfirm,
}: {
  entries: ExtractedEntry[];
  /** Only the latest card, while nothing is being sent, can be confirmed. */
  active: boolean;
  onConfirm: (entries: ExtractedEntry[]) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [amounts, setAmounts] = useState(() => entries.map((e) => String(e.amount ?? "")));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function confirm() {
    const values = amounts.map((a) => (a.trim() === "" ? NaN : Number(a)));
    if (values.some((n) => !Number.isFinite(n) || n < 0)) {
      setError(t.badAmount);
      return;
    }
    setError(null);
    const ok = await onConfirm(entries.map((e, i) => ({ ...e, amount: values[i] })));
    if (ok) {
      setSaved(true);
      setEditing(false);
    }
  }

  const locked = saved || !active;

  return (
    <Bubble side="received">
      <p className="text-sm font-semibold text-neutral-500">Maine yeh samjha:</p>
      <ul className="mt-1 min-w-60 divide-y divide-neutral-100">
        {entries.map((e, i) => {
          const note = entryNote(e);
          return (
            <li key={i} className="flex min-h-11 items-center justify-between gap-3 py-1">
              <span className="min-w-0">
                <span className="block truncate text-base font-medium">{entryLabel(e, t)}</span>
                {note && <span className="block truncate text-xs text-neutral-500">{note}</span>}
              </span>
              {editing && !saved ? (
                <label className="flex shrink-0 items-center gap-1 text-base font-bold">
                  ₹
                  <input
                    value={amounts[i]}
                    onChange={(ev) => setAmounts((as) => as.map((a, j) => (j === i ? ev.target.value : a)))}
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    aria-label={`${entryLabel(e, t)} ${t.amount}`}
                    className="h-10 w-24 rounded-md border border-neutral-300 px-2 text-right text-base font-bold"
                  />
                </label>
              ) : (
                <span className={`shrink-0 text-base font-bold ${AMOUNT_COLOR[e.type] ?? "text-sky-700"}`}>
                  {rs(Number(amounts[i]) || 0)}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {error && (
        <p className="mt-1 text-sm font-semibold text-red-600" role="alert">
          {error}
        </p>
      )}
      {saved ? (
        <p className="mt-2 text-sm font-semibold text-green-700">✓ Khata mein likh diya</p>
      ) : (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setEditing(true)}
            disabled={locked || editing}
            className="h-11 rounded-full border border-[#008069] text-base font-semibold text-[#008069] disabled:opacity-40"
          >
            Badlo
          </button>
          <button
            type="button"
            onClick={() => void confirm()}
            disabled={locked}
            className="h-11 rounded-full bg-[#008069] text-base font-semibold text-white disabled:opacity-40"
          >
            Sahi hai
          </button>
        </div>
      )}
    </Bubble>
  );
}
