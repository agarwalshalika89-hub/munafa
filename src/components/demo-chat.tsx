"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { MAX_AUDIO_SECONDS, NOT_HEARD } from "@/lib/audio";
import { T, entryLabel, rs, udhaarNote } from "@/lib/ledger-labels";
import { UDHAAR_TYPES, type ExtractedEntry, type MessageSource } from "@/lib/ledger";
import type { Thread } from "@/lib/thread";
import type { Summary } from "@/lib/save";
import { speakHindi, speechSupported, summaryToHindiSpeech } from "@/lib/speech-hi";
import { noopSubscribe } from "./ledger-view";
import type { MicControl } from "./bolo";
import { clock, useRecorder, type RecorderProblem } from "./use-recorder";

const MAX_TEXT_LENGTH = 1000;
const GREETING = "Namaste Raju! Aaj ka hisaab bhejiye.";
const FAILED = "Kuch gadbad hui, dobara bhejiye";
const NOTHING_TODAY = "Theek hai, aaj koi entry nahi";
const TOO_LONG = "Sandesh bahut lamba ho gaya. Chhota karke dobara bhejiye.";

/** What to say when a voice note can't be recorded or read. The text box and chips keep working. */
const RECORDER_PROBLEM: Record<RecorderProblem, string> = {
  blocked: "Mic ki ijaazat nahi mili. Browser mein mic allow kijiye, ya likh kar bhejiye.",
  "no-mic": "Mic nahi mila. Aap likh kar bhej sakte hain.",
  unsupported: "Is browser mein voice note nahi chalta. Likh kar bhejiye.",
  failed: "Recording shuru nahi ho payi. Likh kar bhejiye.",
  "too-short": "Voice note bahut chhota tha. Mic dabaiye, boliye, phir dobara dabaiye.",
};
const VOICE_ERROR: Record<string, string> = {
  not_heard: NOT_HEARD,
  audio_too_long: `Voice note bahut lamba hai. ${MAX_AUDIO_SECONDS} second tak boliye.`,
  audio_too_large: `Voice note bahut lamba hai. ${MAX_AUDIO_SECONDS} second tak boliye.`,
  audio_format: "Yeh voice note chal nahi paya. Dobara record kijiye ya likh dijiye.",
};

/** A failed /api/voice call; `code` is set for voice note problems. */
class ApiError extends Error {
  constructor(
    public status: number,
    public code: string | null,
  ) {
    super(`HTTP ${status}`);
  }
}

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
  /** heard: what speech-to-text made of it, once known. */
  | { id: number; kind: "voice"; url: string; seconds: number; heard: string | null }
  | { id: number; kind: "received"; text: string; sub?: string; speech?: string }
  | { id: number; kind: "readback"; transcript: string; entries: ExtractedEntry[]; source: MessageSource };

/** A message before it gets an id. */
type NewMessage = Message extends infer M ? (M extends Message ? Omit<M, "id"> : never) : never;

type StepAResponse = {
  /** The whole thread as text; saved with the entries in Step B. */
  transcript: string;
  thread?: Thread;
  /** Voice notes only: the words heard. */
  heard?: string;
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
  mic,
}: {
  vendorId: string;
  /** Called after entries are saved, so the ledger can refresh. */
  onSaved: () => void;
  /** Called after the demo data is reset. */
  onReset: () => void;
  /** A mic button outside the chat (the app's Bolo button). The chat then hides its own. */
  mic?: MicControl;
}) {
  const [messages, setMessages] = useState<Message[]>(greeting);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [resetting, setResetting] = useState(false);
  // When Munafa asked a question: the thread so far and the question. The
  // answer is sent with them, never glued onto the message text.
  // voice: some of it was spoken, so the entries are saved as voice.
  const [pending, setPending] = useState<{ thread: Thread; question: string; voice: boolean } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Voice note recordings live in the browser only, as object URLs. Freed on reset or when the
  // tab closes, not in an effect cleanup: that also runs when Next.js hides this page on
  // navigation, and the voice bubbles must still play on return.
  const audioUrls = useRef<string[]>([]);

  const recorder = useRecorder({
    onDone: (audio, seconds) => void sendVoice(audio, seconds),
    onProblem: (problem) => add({ kind: "received", text: RECORDER_PROBLEM[problem] }),
  });
  const locked = busy || recorder.recording;

  const add = (m: NewMessage) => {
    const id = nextId++;
    setMessages((ms) => [...ms, { ...m, id }]);
    return id;
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);

  // Hand the recorder to the outside mic button, if there is one.
  const toggleMic = useRef(() => {});
  useEffect(() => {
    toggleMic.current = () => {
      if (!busy || recorder.recording) recorder.toggle();
    };
  });
  const attachMic = mic?.attach;
  const reportMic = mic?.report;
  useEffect(() => attachMic?.(() => toggleMic.current()), [attachMic]);
  useEffect(() => reportMic?.({ recording: recorder.recording, disabled: busy }), [reportMic, recorder.recording, busy]);

  async function post(fields: Record<string, string | Blob>): Promise<unknown> {
    const form = new FormData();
    form.set("vendor_id", vendorId);
    form.set("channel", "web_demo");
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    const res = await fetch("/api/voice", { method: "POST", body: form });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { code?: unknown } | null;
      throw new ApiError(res.status, typeof body?.code === "string" ? body.code : null);
    }
    return res.json();
  }

  /** The fields that make a message an answer to the pending question. */
  const threadFields = (): Record<string, string> =>
    pending
      ? { thread: JSON.stringify({ message: pending.thread.message, clarifications: pending.thread.clarifications, question: pending.question }) }
      : {};

  /** After Step A: ask the question, say there's nothing to save, or show the read-back card. */
  function showStepA(data: StepAResponse, said: string, spoken: boolean) {
    const voice = spoken || (pending?.voice ?? false);
    const transcript = data.transcript || said;
    if (data.needs_clarification) {
      const question = data.question || "Aaj kya becha ya khareeda?";
      setPending({ thread: data.thread ?? { message: said, clarifications: [] }, question, voice });
      add({ kind: "received", text: question });
    } else if (data.entries.length === 0) {
      // The vendor said nothing happened today: nothing to confirm or save.
      setPending(null);
      add({ kind: "received", text: NOTHING_TODAY });
    } else {
      setPending(null);
      add({ kind: "readback", transcript, entries: data.entries, source: voice ? "voice" : "typed" });
    }
  }

  async function send(raw: string) {
    const text = raw.trim();
    if (!text || locked) return;
    if (text.length > MAX_TEXT_LENGTH) {
      setInput(text);
      add({ kind: "received", text: TOO_LONG });
      return;
    }

    add({ kind: "sent", text });
    setInput("");
    setBusy(true);
    try {
      const data = (await post({ text, ...threadFields() })) as StepAResponse;
      showStepA(data, text, false);
    } catch {
      setInput(text);
      add({ kind: "received", text: FAILED });
    } finally {
      setBusy(false);
    }
  }

  async function sendVoice(audio: Blob, seconds: number) {
    if (busy) return;
    const url = URL.createObjectURL(audio);
    audioUrls.current.push(url);
    const id = add({ kind: "voice", url, seconds, heard: null });
    setBusy(true);
    try {
      const ext = audio.type.includes("mp4") ? "m4a" : audio.type.includes("ogg") ? "ogg" : "webm";
      const fields = { audio: new File([audio], `voice-note.${ext}`, { type: audio.type }), ...threadFields() };
      const data = (await post(fields)) as StepAResponse;
      const heard = data.heard ?? data.transcript;
      setMessages((ms) => ms.map((m) => (m.id === id && m.kind === "voice" ? { ...m, heard } : m)));
      showStepA(data, heard, true);
    } catch (error) {
      const code = error instanceof ApiError ? error.code : null;
      add({ kind: "received", text: (code && VOICE_ERROR[code]) || FAILED });
    } finally {
      setBusy(false);
    }
  }

  async function confirm(transcript: string, entries: ExtractedEntry[], source: MessageSource): Promise<boolean> {
    setBusy(true);
    try {
      const data = (await post({ confirm: "true", transcript, entries: JSON.stringify(entries), source })) as StepBResponse;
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
    if (resetting || locked) return;
    setResetting(true);
    try {
      const res = await fetch("/api/demo/reset", { method: "POST" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setMessages(greeting());
      freeAudio(audioUrls.current.splice(0));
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
          ) : m.kind === "voice" ? (
            <VoiceBubble key={m.id} url={m.url} seconds={m.seconds} heard={m.heard} />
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
              onConfirm={(entries) => confirm(m.transcript, entries, m.source)}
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
              disabled={locked}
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
          {recorder.recording ? (
            <div
              role="timer"
              aria-label="Recording"
              className="flex h-12 min-w-0 flex-1 items-center gap-2 rounded-full border border-red-200 bg-white px-4 text-base"
            >
              <span className="h-3 w-3 shrink-0 animate-pulse rounded-full bg-red-600" aria-hidden="true" />
              <span className="font-semibold tabular-nums text-red-700">
                {clock(recorder.elapsed)} / {clock(MAX_AUDIO_SECONDS)}
              </span>
              <span className="truncate text-sm text-neutral-500">Boliye…</span>
            </div>
          ) : (
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              maxLength={MAX_TEXT_LENGTH}
              placeholder={pending ? "Jawab likhiye…" : "Aaj ka hisaab likhiye…"}
              aria-label="Message"
              className="h-12 min-w-0 flex-1 rounded-full border border-neutral-300 bg-white px-4 text-base"
            />
          )}
          {!mic && <MicButton recording={recorder.recording} disabled={busy} hintId="mic-hint" onClick={recorder.toggle} />}
          <button
            type="submit"
            disabled={locked || !input.trim()}
            aria-label="Bhejo"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#008069] text-white disabled:opacity-50"
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden="true">
              <path d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12.6 2-12.6 2z" />
            </svg>
          </button>
        </form>
        <p id="mic-hint" className="mt-1 text-right text-xs text-neutral-500">
          {recorder.recording
            ? mic
              ? "Rokne ke liye Rokein dabaiye"
              : "Rokne ke liye mic dobara dabaiye"
            : mic
              ? `Bolo dabaiye, boliye (${MAX_AUDIO_SECONDS} sec tak), phir Rokein`
              : `🎤 Mic dabaiye, boliye (${MAX_AUDIO_SECONDS} sec tak), phir dobara dabaiye`}
        </p>

        <div className="mt-1 flex flex-col items-center gap-0.5 text-center">
          <button
            type="button"
            onClick={() => void reset()}
            disabled={resetting || locked}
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

function freeAudio(urls: string[]) {
  urls.forEach((u) => URL.revokeObjectURL(u));
}

/** Tap to start recording, tap again to stop. */
function MicButton({
  recording,
  disabled,
  hintId,
  onClick,
}: {
  recording: boolean;
  disabled: boolean;
  hintId: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled && !recording}
      aria-label={recording ? "Voice note rokiye" : "Voice note"}
      aria-pressed={recording}
      aria-describedby={hintId}
      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-white disabled:opacity-50 ${
        recording ? "bg-red-600" : "bg-[#008069]"
      }`}
    >
      {recording ? (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
          <rect x="5" y="5" width="14" height="14" rx="2" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
        </svg>
      )}
    </button>
  );
}

/** A sent voice note: play button, progress and length, then what was heard. */
function VoiceBubble({ url, seconds, heard }: { url: string; seconds: number; heard: string | null }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const length = Math.max(1, Math.round(seconds));

  function toggle() {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => setPlaying(false));
    else el.pause();
  }

  return (
    <Bubble side="sent">
      <div className="flex w-56 max-w-full items-center gap-2">
        <button
          type="button"
          onClick={toggle}
          aria-label={playing ? "Voice note roko" : "Voice note suniye"}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#008069] text-white"
        >
          {playing ? (
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
              <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
              <path d="M8 5v14l11-7z" />
            </svg>
          )}
        </button>
        <span className="h-1 min-w-0 flex-1 rounded-full bg-[#008069]/20" aria-hidden="true">
          <span
            className="block h-1 rounded-full bg-[#008069]"
            style={{ width: `${Math.min(100, (position / length) * 100)}%` }}
          />
        </span>
        <span className="shrink-0 text-sm tabular-nums text-neutral-600">{clock(length)}</span>
        <audio
          ref={audioRef}
          src={url}
          preload="metadata"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            setPosition(0);
          }}
          onTimeUpdate={(e) => setPosition(e.currentTarget.currentTime)}
        />
      </div>
      {heard && <p className="mt-1 break-words text-xs text-neutral-600">Maine suna: {heard}</p>}
    </Bubble>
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
  const [amounts, setAmounts] = useState(() => entries.map((e) => (e.amount === null ? "" : String(e.amount))));
  const [names, setNames] = useState(() => entries.map((e) => e.counterparty ?? ""));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // Still missing after the one question: the vendor fills these in on the card.
  const askAmount = entries.map((e) => e.amount === null);
  const askName = entries.map((e) => UDHAAR_TYPES.includes(e.type) && !e.counterparty);
  const values = amounts.map((a) => (a.trim() === "" ? NaN : Number(a)));
  const complete = values.every((n) => Number.isFinite(n) && n >= 0) && names.every((n, i) => !askName[i] || n.trim() !== "");

  async function confirm() {
    if (!complete) {
      setError(t.badAmount);
      return;
    }
    setError(null);
    const ok = await onConfirm(
      entries.map((e, i) => ({ ...e, amount: values[i], counterparty: askName[i] ? names[i].trim() : e.counterparty })),
    );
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
          const label = entryLabel(e, t);
          return (
            <li key={i} className="py-1">
              <div className="flex min-h-11 items-center justify-between gap-3">
                <span className="min-w-0">
                  <span className="block truncate text-base font-medium">{label}</span>
                  {note && <span className="block truncate text-xs text-neutral-500">{note}</span>}
                </span>
                {(editing || askAmount[i]) && !saved ? (
                  <label className="flex shrink-0 items-center gap-1 text-base font-bold">
                    ₹
                    <input
                      value={amounts[i]}
                      onChange={(ev) => setAmounts((as) => as.map((a, j) => (j === i ? ev.target.value : a)))}
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="any"
                      required={askAmount[i]}
                      placeholder={askAmount[i] ? "?" : undefined}
                      disabled={locked}
                      aria-label={`${label} ${t.amount}`}
                      className={`h-10 w-24 rounded-md border px-2 text-right text-base font-bold ${
                        askAmount[i] && amounts[i].trim() === "" ? "border-amber-500 bg-amber-50" : "border-neutral-300"
                      }`}
                    />
                  </label>
                ) : (
                  <span className={`shrink-0 text-base font-bold ${AMOUNT_COLOR[e.type] ?? "text-sky-700"}`}>
                    {rs(Number(amounts[i]) || 0)}
                  </span>
                )}
              </div>
              {askName[i] && !saved && (
                <label className="mb-1 flex items-center gap-2 text-sm text-neutral-600">
                  Kiska?
                  <input
                    value={names[i]}
                    onChange={(ev) => setNames((ns) => ns.map((n, j) => (j === i ? ev.target.value : n)))}
                    maxLength={100}
                    required
                    disabled={locked}
                    aria-label={`${label} naam`}
                    className={`h-10 min-w-0 flex-1 rounded-md border px-2 text-base ${
                      names[i].trim() === "" ? "border-amber-500 bg-amber-50" : "border-neutral-300"
                    }`}
                  />
                </label>
              )}
            </li>
          );
        })}
      </ul>
      {!complete && !saved && !error && (
        <p className="mt-1 text-sm text-amber-700">Khaali jagah bhariye, phir Sahi hai dabaiye.</p>
      )}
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
            disabled={locked || !complete}
            className="h-11 rounded-full bg-[#008069] text-base font-semibold text-white disabled:opacity-40"
          >
            Sahi hai
          </button>
        </div>
      )}
    </Bubble>
  );
}
