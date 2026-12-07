"use client";

import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, useTransition } from "react";
import type { EntryType } from "@/lib/ledger";
import type { LedgerData, LedgerEntry } from "@/lib/ledger-view";
import { speakHindi, speechSupported, todayProfitSpeech } from "@/lib/speech-hi";

type Lang = "hi" | "en";

export const T = {
  hi: {
    todayProfit: "Aaj ka munafa",
    todayLoss: "Aaj ka nuksaan",
    todayCosts: "Aaj ka kharcha",
    salesPending: "Bikri abhi baaki hai",
    sales: "Bikri",
    costs: "kharcha",
    noEntryToday: "Aaj abhi koi entry nahi",
    yesterday: "Kal ka munafa",
    noYesterday: "Kal bhi koi entry nahi",
    biggestCost: "Sabse bada kharcha",
    thisWeek: "is hafte",
    ofCosts: "kul kharche ka",
    udhaar: "Udhaar",
    udhaarSub: "logon se lena hai",
    noUdhaar: "Kisi ka udhaar baaki nahi",
    week: "Pichhle 7 din ka munafa",
    bestDay: "Sabse accha din",
    tip: "Is hafte ki salah",
    entries: "Hisaab",
    noEntries: "Pichhle 30 din mein koi entry nahi",
    today: "Aaj",
    yesterdayShort: "Kal",
    goal: "Lakshya",
    monthProfit: "Is mahine ka munafa",
    speak: "Sunao",
    edit: "Badlo",
    item: "Cheez",
    amount: "Rakam (₹)",
    save: "Save karo",
    delete: "Hatao",
    confirmDelete: "Pakka hatana hai?",
    yesDelete: "Haan, hatao",
    cancel: "Rehne do",
    badAmount: "Rakam 0 ya usse zyada ho",
    failed: "Nahi ho paya. Phir try karo.",
    corrected: "sudhara",
    sale: "Bikri",
    stock: "Maal",
    running: "Kharcha",
    wastage: "Kharab maal",
    udhaarGiven: "udhaar diya",
    udhaarCollected: "wapas mila",
    udhaarTaken: "udhaar liya",
    udhaarRepaid: "lauta diya",
  },
  en: {
    todayProfit: "Today's profit",
    todayLoss: "Today's loss",
    todayCosts: "Today's costs",
    salesPending: "Sales not in yet",
    sales: "Sales",
    costs: "costs",
    noEntryToday: "No entries yet today",
    yesterday: "Yesterday's profit",
    noYesterday: "No entries yesterday either",
    biggestCost: "Biggest cost",
    thisWeek: "this week",
    ofCosts: "of all costs",
    udhaar: "Credit",
    udhaarSub: "owed to you",
    noUdhaar: "Nobody owes you",
    week: "Profit, last 7 days",
    bestDay: "Best day",
    tip: "This week's tip",
    entries: "Entries",
    noEntries: "No entries in the last 30 days",
    today: "Today",
    yesterdayShort: "Yesterday",
    goal: "Goal",
    monthProfit: "Profit this month",
    speak: "Read aloud",
    edit: "Edit",
    item: "Item",
    amount: "Amount (₹)",
    save: "Save",
    delete: "Delete",
    confirmDelete: "Delete this entry?",
    yesDelete: "Yes, delete",
    cancel: "Cancel",
    badAmount: "Amount must be 0 or more",
    failed: "Could not save. Try again.",
    corrected: "corrected",
    sale: "Sale",
    stock: "Stock",
    running: "Expense",
    wastage: "Wasted stock",
    udhaarGiven: "credit given",
    udhaarCollected: "paid back",
    udhaarTaken: "borrowed",
    udhaarRepaid: "repaid",
  },
} as const;

export type Strings = (typeof T)[Lang];

// ---------- formatting ----------

const RUPEE = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const DAY = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const DAY_NUM = new Intl.DateTimeFormat("en-IN", { day: "numeric", timeZone: "UTC" });

export const rs = (n: number) => `${n < 0 ? "−" : ""}₹${RUPEE.format(Math.abs(n))}`;
const dateOf = (d: string) => new Date(`${d}T00:00:00Z`);
const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------- entry labels and icons ----------

type IconKind = "in" | "out" | "wastage" | "udhaar";

/** The fields needed to label an entry; works for saved and not-yet-saved entries. */
type LabelledEntry = Pick<LedgerEntry, "type" | "item" | "counterparty">;

export function iconKind(type: EntryType): IconKind {
  if (type === "sale") return "in";
  if (type === "stock_purchase" || type === "running_cost") return "out";
  if (type === "wastage") return "wastage";
  return "udhaar";
}

/** The row label: the item, or a fallback by type when the item is empty. */
export function entryLabel(e: LabelledEntry, t: Strings): string {
  if (e.item) return capitalise(e.item);
  switch (e.type) {
    case "sale":
      return t.sale;
    case "stock_purchase":
      return t.stock;
    case "running_cost":
      return t.running;
    case "wastage":
      return t.wastage;
    default:
      return e.counterparty ?? t.udhaar;
  }
}

/** For udhaar rows, a few words on which way the money went. */
export function udhaarNote(e: LabelledEntry, t: Strings): string | null {
  const dir = {
    udhaar_given: t.udhaarGiven,
    udhaar_collected: t.udhaarCollected,
    udhaar_taken: t.udhaarTaken,
    udhaar_repaid: t.udhaarRepaid,
  } as Partial<Record<EntryType, string>>;
  const note = dir[e.type];
  if (!note) return null;
  // With an item, the label is the item, so name the person here.
  return e.item && e.counterparty ? `${e.counterparty} · ${note}` : note;
}

const ICON_STYLE: Record<IconKind, string> = {
  in: "bg-green-100 text-green-700",
  out: "bg-red-100 text-red-700",
  wastage: "bg-amber-100 text-amber-700",
  udhaar: "bg-sky-100 text-sky-700",
};

export function EntryIcon({ kind }: { kind: IconKind }) {
  const paths: Record<IconKind, React.ReactNode> = {
    // arrow down into a tray: money in
    in: <path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14" />,
    // arrow up out of a tray: money out
    out: <path d="M12 15V4m0 0-4 4m4-4 4 4M5 19h14" />,
    // bin: wastage
    wastage: <path d="M5 7h14M10 7V5h4v2m-7 0 1 12h8l1-12" />,
    // person: udhaar
    udhaar: <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8c0-3.5 3-6 7-6s7 2.5 7 6" />,
  };
  return (
    <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${ICON_STYLE[kind]}`}>
      <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {paths[kind]}
      </svg>
    </span>
  );
}

// ---------- language preference (kept in localStorage) ----------

const LANG_KEY = "munafa.lang";
const langListeners = new Set<() => void>();

function subscribeLang(listener: () => void) {
  langListeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    langListeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function readLang(): Lang {
  try {
    return window.localStorage.getItem(LANG_KEY) === "en" ? "en" : "hi";
  } catch {
    return "hi";
  }
}

function writeLang(lang: Lang) {
  try {
    window.localStorage.setItem(LANG_KEY, lang);
  } catch {
    // Private mode: the choice just isn't remembered.
  }
  langListeners.forEach((l) => l());
}

export const noopSubscribe = () => () => {};

// ---------- page ----------

/** The vendor's language choice (हिं/EN), remembered in the browser. */
export function useLang(): Lang {
  return useSyncExternalStore(subscribeLang, readLang, () => "hi" as Lang);
}

export function LedgerView({
  data,
  embedded = false,
  highlightIds,
}: {
  data: LedgerData;
  /** Render inside another page: a <div> instead of <main>. */
  embedded?: boolean;
  /** Entry ids to highlight, e.g. just-saved entries. */
  highlightIds?: ReadonlySet<string>;
}) {
  const lang = useLang();
  const t = T[lang];
  const [editing, setEditing] = useState<LedgerEntry | null>(null);
  const Root = embedded ? "div" : "main";

  return (
    <Root className="mx-auto w-full max-w-md flex-1 bg-neutral-50 px-4 pb-10 pt-3 text-neutral-900">
      <header className="flex items-center justify-between gap-3">
        <p className="truncate text-lg font-semibold">{data.vendor.name}</p>
        <div className="flex shrink-0 rounded-full border border-neutral-300 bg-white p-1" role="group" aria-label="Language">
          {(["hi", "en"] as const).map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => writeLang(l)}
              aria-pressed={lang === l}
              className={`h-10 min-w-12 rounded-full px-3 text-base font-semibold ${
                lang === l ? "bg-neutral-900 text-white" : "text-neutral-600"
              }`}
            >
              {l === "hi" ? "हिं" : "EN"}
            </button>
          ))}
        </div>
      </header>

      <TodayCard data={data} t={t} />
      <BiggestCostCard data={data} t={t} />
      <UdhaarCard data={data} t={t} />
      <WeekChart data={data} t={t} />
      {data.tip && (data.tip.message_hi || data.tip.message_en) && (
        <section className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <h2 className="text-sm font-semibold text-amber-800">💡 {t.tip}</h2>
          <p className="mt-1 text-lg leading-snug">
            {(lang === "en" ? data.tip.message_en : data.tip.message_hi) ?? data.tip.message_hi ?? data.tip.message_en}
          </p>
        </section>
      )}
      <EntryList data={data} t={t} onEdit={setEditing} highlightIds={highlightIds} />
      <GoalCard data={data} t={t} />

      {editing && <EntryEditor key={editing.id} entry={editing} t={t} onClose={() => setEditing(null)} />}
    </Root>
  );
}

function Card({ children, className = "mt-3", padded = true }: { children: React.ReactNode; className?: string; padded?: boolean }) {
  return <section className={`rounded-2xl bg-white shadow-sm ${padded ? "p-4" : ""} ${className}`}>{children}</section>;
}

function TodayCard({ data, t }: { data: LedgerData; t: Strings }) {
  const today = data.todayTotals;
  const canSpeak = useSyncExternalStore(noopSubscribe, speechSupported, () => false);

  // Always Hindi, in Devanagari so a hi-IN voice pronounces it well.
  const speak = () => speakHindi(todayProfitSpeech(today));
  // Before today's first sale, costs alone are a partial day, not a loss.
  const noSaleYet = today !== null && today.sales <= 0;

  return (
    <Card className="mt-3">
      <div className="flex items-start justify-between gap-2">
        <h1 className="text-lg font-semibold text-neutral-600">
          {noSaleYet ? t.todayCosts : today && today.profit < 0 ? t.todayLoss : t.todayProfit}
        </h1>
        {canSpeak && (
          <button
            type="button"
            onClick={speak}
            aria-label={t.speak}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-2xl active:bg-neutral-200"
          >
            🔊
          </button>
        )}
      </div>
      {today && noSaleYet ? (
        <>
          <p className="text-6xl font-extrabold leading-none tracking-tight text-neutral-800">{rs(today.costs)}</p>
          <p className="mt-2 text-base text-neutral-600">{t.salesPending}</p>
        </>
      ) : today ? (
        <>
          <p
            className={`text-6xl font-extrabold leading-none tracking-tight ${
              today.profit > 0 ? "text-green-600" : today.profit < 0 ? "text-red-600" : "text-neutral-800"
            }`}
          >
            {rs(today.profit)}
          </p>
          <p className="mt-2 text-base text-neutral-600">
            {t.sales} {rs(today.sales)} − {t.costs} {rs(today.costs)}
          </p>
        </>
      ) : (
        <>
          <p className="text-3xl font-bold leading-tight text-neutral-800">{t.noEntryToday}</p>
          <p className="mt-2 text-base text-neutral-600">
            {data.yesterdayProfit === null ? t.noYesterday : `${t.yesterday}: ${rs(data.yesterdayProfit)}`}
          </p>
        </>
      )}
    </Card>
  );
}

function BiggestCostCard({ data, t }: { data: LedgerData; t: Strings }) {
  const c = data.biggestCost;
  if (!c) return null;
  const name = c.item ? capitalise(c.item) : c.type === "stock_purchase" ? t.stock : t.running;
  return (
    <Card>
      <h2 className="text-sm font-semibold text-neutral-500">
        {t.biggestCost} · {t.thisWeek}
      </h2>
      <div className="mt-1 flex items-baseline justify-between gap-3">
        <p className="truncate text-2xl font-bold">{name}</p>
        <p className="shrink-0 text-2xl font-bold text-red-600">{rs(c.amount)}</p>
      </div>
      <p className="text-base text-neutral-600">
        {Math.round(c.percent)}% {t.ofCosts}
      </p>
    </Card>
  );
}

function UdhaarCard({ data, t }: { data: LedgerData; t: Strings }) {
  const [open, setOpen] = useState(false);
  const { total, people } = data.udhaar;
  return (
    <Card padded={false}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        disabled={people.length === 0}
        className="flex min-h-16 w-full items-center justify-between gap-3 rounded-2xl p-4 text-left"
      >
        <span>
          <span className="block text-sm font-semibold text-neutral-500">{t.udhaar}</span>
          <span className="block text-base text-neutral-600">{people.length ? t.udhaarSub : t.noUdhaar}</span>
        </span>
        <span className="flex items-center gap-2">
          <span className="text-2xl font-bold text-sky-700">{rs(total)}</span>
          {people.length > 0 && (
            <svg
              viewBox="0 0 24 24"
              className={`h-6 w-6 text-neutral-400 transition-transform ${open ? "rotate-180" : ""}`}
              fill="none"
              stroke="currentColor"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          )}
        </span>
      </button>
      {open && (
        <ul className="border-t border-neutral-100 px-4 pb-2">
          {people.map((p) => (
            <li key={p.counterparty} className="flex min-h-12 items-center justify-between border-b border-neutral-100 text-lg last:border-0">
              <span className="truncate">{p.counterparty}</span>
              <span className="font-semibold">{rs(p.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

const CHART_HEIGHT = 120;

function WeekChart({ data, t }: { data: LedgerData; t: Strings }) {
  const values = data.chart.map((d) => d.profit ?? 0);
  const maxPos = Math.max(0, ...values);
  const maxNeg = Math.max(0, ...values.map((v) => -v));
  const span = maxPos + maxNeg || 1;
  const posHeight = (CHART_HEIGHT * maxPos) / span;
  const negHeight = CHART_HEIGHT - posHeight;
  const best = data.chart.find((d) => d.best);

  return (
    <Card>
      <h2 className="text-sm font-semibold text-neutral-500">{t.week}</h2>
      <div className="mt-3 grid grid-cols-7 gap-1">
        {data.chart.map((d) => {
          const h = d.profit === null ? 0 : (CHART_HEIGHT * Math.abs(d.profit)) / span;
          const negative = (d.profit ?? 0) < 0;
          const color = d.best ? "bg-green-600" : negative ? "bg-red-300" : "bg-green-200";
          return (
            <div key={d.date} className="flex flex-col items-center">
              <span
                className={`h-4 whitespace-nowrap text-[10px] leading-4 tracking-tighter tabular-nums ${
                  d.best ? "font-bold text-green-700" : "text-neutral-500"
                }`}
              >
                {d.profit === null ? "—" : rs(d.profit)}
              </span>
              <div className="flex w-full flex-col" style={{ height: CHART_HEIGHT }}>
                <div className="flex w-full items-end" style={{ height: posHeight }}>
                  {!negative && <div className={`w-full rounded-t-md ${color}`} style={{ height: h }} />}
                </div>
                <div className="flex w-full items-start border-t border-neutral-300" style={{ height: negHeight }}>
                  {negative && <div className={`w-full rounded-b-md ${color}`} style={{ height: h }} />}
                </div>
              </div>
              <span className={`mt-1 text-sm ${d.date === data.today ? "font-bold" : "text-neutral-500"}`}>
                {d.date === data.today ? t.today : DAY_NUM.format(dateOf(d.date))}
              </span>
            </div>
          );
        })}
      </div>
      {best && best.profit !== null && (
        <p className="mt-2 text-base text-neutral-600">
          ★ {t.bestDay}: {DAY.format(dateOf(best.date))} · <span className="font-semibold text-green-700">{rs(best.profit)}</span>
        </p>
      )}
    </Card>
  );
}

function dayHeading(date: string, today: string, t: Strings): string {
  if (date === today) return t.today;
  const y = dateOf(today);
  y.setUTCDate(y.getUTCDate() - 1);
  if (date === y.toISOString().slice(0, 10)) return t.yesterdayShort;
  return DAY.format(dateOf(date));
}

function EntryList({
  data,
  t,
  onEdit,
  highlightIds,
}: {
  data: LedgerData;
  t: Strings;
  onEdit: (e: LedgerEntry) => void;
  highlightIds?: ReadonlySet<string>;
}) {
  const groups: { date: string; entries: LedgerEntry[] }[] = [];
  for (const e of data.entries) {
    const last = groups[groups.length - 1];
    if (last && last.date === e.entry_date) last.entries.push(e);
    else groups.push({ date: e.entry_date, entries: [e] });
  }

  return (
    <section className="mt-6">
      <h2 className="text-xl font-bold">{t.entries}</h2>
      {groups.length === 0 && <p className="mt-2 text-base text-neutral-600">{t.noEntries}</p>}
      {groups.map((g) => (
        <div key={g.date} className="mt-3">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">{dayHeading(g.date, data.today, t)}</h3>
          <ul className="mt-1 overflow-hidden rounded-2xl bg-white shadow-sm">
            {g.entries.map((e) => {
              const kind = iconKind(e.type);
              const note = udhaarNote(e, t);
              return (
                <li
                  key={e.id}
                  data-entry-id={e.id}
                  className={`border-b border-neutral-100 transition-colors duration-700 last:border-0 ${
                    highlightIds?.has(e.id) ? "bg-green-100" : ""
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onEdit(e)}
                    aria-label={`${t.edit}: ${entryLabel(e, t)} ${rs(e.amount)}`}
                    className="flex min-h-16 w-full items-center gap-3 px-3 py-2 text-left active:bg-neutral-100"
                  >
                    <EntryIcon kind={kind} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-lg font-medium">{entryLabel(e, t)}</span>
                      {(note || e.source === "corrected") && (
                        <span className="block truncate text-sm text-neutral-500">
                          {[note, e.source === "corrected" ? `✎ ${t.corrected}` : null].filter(Boolean).join(" · ")}
                        </span>
                      )}
                    </span>
                    <span
                      className={`shrink-0 text-lg font-bold ${
                        kind === "in" ? "text-green-700" : kind === "out" ? "text-red-600" : kind === "wastage" ? "text-amber-700" : "text-sky-700"
                      }`}
                    >
                      {rs(e.amount)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

function GoalCard({ data, t }: { data: LedgerData; t: Strings }) {
  const goal = data.vendor.goal_amount;
  if (!goal || goal <= 0) return null;
  const pct = Math.min(100, Math.max(0, (data.monthProfit / goal) * 100));
  return (
    <Card className="mt-6">
      <h2 className="text-sm font-semibold text-neutral-500">🎯 {t.goal}</h2>
      {data.vendor.goal_text && <p className="mt-1 text-xl font-bold">{data.vendor.goal_text}</p>}
      <div
        className="mt-3 h-5 w-full overflow-hidden rounded-full bg-neutral-200"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
      >
        <div className="h-full rounded-full bg-green-600" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 flex justify-between text-base text-neutral-600">
        <span>
          {t.monthProfit}: <span className="font-semibold text-neutral-900">{rs(data.monthProfit)}</span>
        </span>
        <span>{rs(goal)}</span>
      </p>
    </Card>
  );
}

function EntryEditor({ entry, t, onClose }: { entry: LedgerEntry; t: Strings; onClose: () => void }) {
  const router = useRouter();
  const [item, setItem] = useState(entry.item ?? "");
  const [amount, setAmount] = useState(String(entry.amount));
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  async function send(method: "PATCH" | "DELETE", body?: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/entries/${entry.id}`, {
        method,
        headers: body ? { "content-type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(data?.error ?? t.failed);
        return;
      }
      // Re-read every total from the database views.
      startTransition(() => {
        router.refresh();
        onClose();
      });
    } catch {
      setError(t.failed);
    } finally {
      setBusy(false);
    }
  }

  function save() {
    const trimmed = amount.trim();
    const n = Number(trimmed);
    if (trimmed === "" || !Number.isFinite(n) || n < 0) {
      setError(t.badAmount);
      return;
    }
    const changes: Record<string, unknown> = {};
    const newItem = item.trim();
    if (newItem !== (entry.item ?? "")) changes.item = newItem || null;
    if (n !== entry.amount) changes.amount = n;
    if (Object.keys(changes).length === 0) {
      onClose();
      return;
    }
    void send("PATCH", changes);
  }

  const disabled = busy || refreshing;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40" onClick={disabled ? undefined : onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.edit}
        className="w-full max-w-md rounded-t-3xl bg-white p-5 pb-8 text-neutral-900 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3">
          <EntryIcon kind={iconKind(entry.type)} />
          <p className="flex-1 truncate text-xl font-bold">{entryLabel(entry, t)}</p>
          <button type="button" onClick={onClose} disabled={disabled} aria-label={t.cancel} className="h-12 w-12 text-2xl text-neutral-500">
            ✕
          </button>
        </div>

        {confirming ? (
          <div className="mt-5">
            <p className="text-xl font-semibold">{t.confirmDelete}</p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <button type="button" onClick={() => setConfirming(false)} disabled={disabled} className="h-14 rounded-xl border border-neutral-300 text-lg font-semibold">
                {t.cancel}
              </button>
              <button type="button" onClick={() => void send("DELETE")} disabled={disabled} className="h-14 rounded-xl bg-red-600 text-lg font-semibold text-white disabled:opacity-60">
                {t.yesDelete}
              </button>
            </div>
          </div>
        ) : (
          <form
            className="mt-4"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <label className="block text-sm font-semibold text-neutral-600">
              {t.item}
              <input
                value={item}
                onChange={(e) => setItem(e.target.value)}
                maxLength={100}
                className="mt-1 h-14 w-full rounded-xl border border-neutral-300 px-3 text-xl font-normal text-neutral-900"
              />
            </label>
            <label className="mt-3 block text-sm font-semibold text-neutral-600">
              {t.amount}
              <input
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                inputMode="decimal"
                type="number"
                min={0}
                step="any"
                className="mt-1 h-14 w-full rounded-xl border border-neutral-300 px-3 text-2xl font-bold text-neutral-900"
              />
            </label>
            {error && <p className="mt-3 text-base font-semibold text-red-600" role="alert">{error}</p>}
            <div className="mt-5 grid grid-cols-2 gap-3">
              <button type="button" onClick={() => setConfirming(true)} disabled={disabled} className="h-14 rounded-xl border border-red-300 text-lg font-semibold text-red-600">
                {t.delete}
              </button>
              <button type="submit" disabled={disabled} className="h-14 rounded-xl bg-green-600 text-lg font-semibold text-white disabled:opacity-60">
                {t.save}
              </button>
            </div>
          </form>
        )}
        {confirming && error && <p className="mt-3 text-base font-semibold text-red-600" role="alert">{error}</p>}
      </div>
    </div>
  );
}
