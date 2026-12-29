import Image from "next/image";
import Link from "next/link";
import type { EntryType } from "@/lib/ledger";
import type { LedgerData, LedgerEntry } from "@/lib/ledger-view";
import { DAY, DAY_NUM, T, dateOf, entryLabel, rs, udhaarNote } from "@/lib/ledger-labels";
import { todayProfitSpeech } from "@/lib/speech-hi";
import { changeFromYesterday, dateRange, entriesOn, entrySign, goalProgress, todayState } from "@/lib/home";
import { BrandIcon, type IconName } from "./brand-icon";
import { ScreenHeader } from "./screen-header";
import { SunoButton } from "./suno-button";

const t = T.hi;

/** Home (Aaj), as on page 10 of the brand guidelines. Every number comes from the database. */
export function HomeView({ data }: { data: LedgerData }) {
  return (
    <>
      <ScreenHeader
        right={
          <p className="munafa-action flex items-center gap-2">
            <BrandIcon name="calendar" />
            <time dateTime={data.today}>{DAY.format(dateOf(data.today))}</time>
          </p>
        }
      >
        <Today data={data} />
      </ScreenHeader>
      <main className="app-main app-column pt-5">
        <Week data={data} />
        <Entries data={data} />
        <Goal data={data} />
      </main>
    </>
  );
}

/** Width of an amount in em, rounded up: DM Sans digits are about 0.62em, commas and points 0.3em. */
const emWidth = (text: string) => [...text].reduce((w, c) => w + (c === "," || c === "." ? 0.3 : 0.62), 0);

/**
 * Text that must stay on one line: the brand size, or smaller when the amount
 * is long or the vendor's text size is large.
 */
const oneLine = (rem: number, text: string, width: string) => ({ fontSize: `min(${rem}rem, calc(${width} / ${emWidth(text).toFixed(2)}))` });
const COLUMN = "(var(--app-column) - 40px)";

function Today({ data }: { data: LedgerData }) {
  const totals = data.todayTotals;
  const state = todayState(totals);
  const amount = totals && rs(state === "costs-only" ? totals.costs : totals.profit);
  const heading = { empty: t.todayProfit, profit: t.todayProfit, loss: t.todayLoss, "costs-only": t.todayCosts }[state];

  // The profit comes first: the cart gives way to amounts of ₹10,000 and more.
  const cart = amount && emWidth(amount) > 4 ? 120 : 150;

  return (
    <>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <h1 className="munafa-heading">{heading}</h1>
          {amount ? (
            <p className="munafa-profit whitespace-nowrap tabular-nums" style={oneLine(3.5, amount, `(${COLUMN} - ${cart + 8}px)`)}>
              {amount}
            </p>
          ) : (
            <p className="munafa-amount mt-1">{t.noEntryToday}</p>
          )}
          {state === "costs-only" && <p className="munafa-body">{t.salesPending}</p>}
          <SunoButton text={todayProfitSpeech(totals)} />
        </div>
        <Image
          src="/brand/thela-on-green.svg"
          alt=""
          width={cart}
          height={Math.round((cart * 220) / 240)}
          unoptimized
          loading="eager"
          className="shrink-0"
        />
      </div>
      {state === "empty" && <p className="munafa-body mt-3">Bolo dabaiye aur aaj ka hisaab bataiye.</p>}
      <div className="mt-4 overflow-hidden border-t border-white/25 py-3">
        <dl className="-ml-[21px] flex flex-wrap">
          <Total icon="income" label={t.sales} amount={totals?.sales ?? 0} />
          <Total icon="expense" label="Kharcha" amount={totals?.costs ?? 0} />
        </dl>
      </div>
    </>
  );
}

function Total({ icon, label, amount }: { icon: IconName; label: string; amount: number }) {
  // The line on the left divides the two; on the first of a row it falls outside and is clipped.
  return (
    <div className="flex min-w-fit flex-1 items-center gap-2.5 border-l border-white/25 py-1 pl-[20px] pr-[10px]">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15">
        <BrandIcon name={icon} className="h-5 w-5" />
      </span>
      <div>
        <dt className="munafa-helper">{label}</dt>
        <dd className="munafa-amount whitespace-nowrap tabular-nums">{rs(amount)}</dd>
      </div>
    </div>
  );
}

const CHART_HEIGHT = 72;

function Week({ data }: { data: LedgerData }) {
  const values = data.chart.map((d) => d.profit ?? 0);
  const above = Math.max(0, ...values);
  const below = Math.max(0, ...values.map((v) => -v));
  const scale = CHART_HEIGHT / (above + below || 1);
  const change = changeFromYesterday(data);
  // Above the bars, as in the guidelines, amounts have no ₹. All are the size the longest one allows.
  const labels = data.chart.map((d) => (d.profit === null ? "—" : rs(d.profit).replace("₹", "")));
  const longest = labels.reduce((a, b) => (emWidth(b) > emWidth(a) ? b : a), "");

  return (
    <section aria-labelledby="week-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id="week-heading" className="munafa-heading">
          7 din ka munafa
        </h2>
        <p className="munafa-helper text-positive" style={{ fontWeight: 700 }}>
          {dateRange(data.chart[0].date, data.today)}
        </p>
      </div>
      <ol className="mt-3 grid grid-cols-7">
        {data.chart.map((d, i) => {
          const isToday = d.date === data.today;
          const profit = d.profit;
          const height = Math.max(profit ? 2 : 0, Math.abs(profit ?? 0) * scale);
          const loss = (profit ?? 0) < 0;
          const color = loss ? (isToday ? "bg-danger" : "bg-danger/50") : isToday ? "bg-positive" : "bg-[#AADAC4]";
          return (
            <li key={d.date} className="flex flex-col items-center">
              <span className="sr-only">
                {isToday ? t.today : DAY.format(dateOf(d.date))}: {profit === null ? "koi hisaab nahi" : rs(profit)}
              </span>
              <div aria-hidden="true" className="flex w-full flex-col items-center">
                <div className="flex w-full flex-col items-center justify-end" style={{ height: `calc(${above * scale}px + 1.5rem)` }}>
                  <span
                    className={`munafa-tab whitespace-nowrap tabular-nums ${loss ? "text-danger" : isToday ? "text-positive" : "text-ink"}`}
                    style={oneLine(0.8125, longest, `(${COLUMN} / 7 - 3px)`)}
                  >
                    {labels[i]}
                  </span>
                  {!loss && <span className={`mt-1 w-[26px] shrink-0 rounded-t-[4px] ${color}`} style={{ height }} />}
                </div>
                <div className="w-full border-t border-line" style={{ height: below * scale + 1 }}>
                  {loss && <span className={`mx-auto block w-[26px] rounded-b-[4px] ${color}`} style={{ height }} />}
                </div>
                <span
                  className={`munafa-tab mt-1 ${isToday ? "text-positive" : "text-muted"}`}
                  style={{ fontSize: "min(0.8125rem, 5vw, 24px)", fontWeight: isToday ? 700 : 400 }}
                >
                  {isToday ? t.today : DAY_NUM.format(dateOf(d.date))}
                </span>
              </div>
            </li>
          );
        })}
      </ol>
      {change !== null && (
        <p className="munafa-action mt-3 flex items-center gap-2.5 rounded-[var(--munafa-corner)] bg-mint px-3 py-2 text-evergreen">
          <BrandIcon name="trend" className={`h-5 w-5 ${change < 0 ? "-scale-y-100" : ""}`} />
          {change === 0 ? "Kal jitna hi munafa" : `Kal se ${rs(Math.abs(change))} ${change > 0 ? "zyada" : "kam"}`}
        </p>
      )}
    </section>
  );
}

const TYPE_ICON: Record<EntryType, IconName> = {
  sale: "shop",
  stock_purchase: "expense",
  running_cost: "expense",
  wastage: "delete",
  udhaar_given: "udhaar",
  udhaar_collected: "udhaar",
  udhaar_taken: "udhaar",
  udhaar_repaid: "udhaar",
};
const ITEM_ICON: Record<string, IconName> = { aloo: "potato", tel: "oil" };

function entryIcon(e: LedgerEntry): IconName {
  const cost = e.type === "stock_purchase" || e.type === "running_cost";
  return (cost && ITEM_ICON[e.item?.trim().toLowerCase() ?? ""]) || TYPE_ICON[e.type];
}

/** The few words after the item: which way udhaar went, wastage, and corrections. */
function entryNote(e: LedgerEntry): string | null {
  const kind = udhaarNote(e, t) ?? (e.type === "wastage" && e.item ? t.wastage : null);
  return [kind, e.source === "corrected" ? "badla gaya" : null].filter(Boolean).join(" · ") || null;
}

function Entries({ data }: { data: LedgerData }) {
  const entries = entriesOn(data.entries, data.today);
  return (
    <section aria-labelledby="entries-heading" className="mt-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 id="entries-heading" className="munafa-heading">
          Aaj ka hisaab
        </h2>
        <Link href="/khata" className="munafa-action -mr-1 flex min-h-12 items-center gap-1 pl-3 text-positive active:text-pressed">
          Khata
          <BrandIcon name="next" className="h-5 w-5" />
        </Link>
      </div>
      {entries.length === 0 ? (
        <p className="munafa-body pb-2 text-muted">Aaj abhi kuch nahi likha.</p>
      ) : (
        <ul>
          {entries.map((e) => {
            const note = entryNote(e);
            return (
              <li key={e.id} className="flex min-h-12 items-center gap-3 py-1.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F1F5F2]">
                  <BrandIcon name={entryIcon(e)} className="h-5 w-5" />
                </span>
                <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3">
                  <p className="min-w-0 break-words">
                    <span className="munafa-action">{entryLabel(e, t)}</span>
                    {note && <span className="munafa-helper ml-2.5 text-muted">{note}</span>}
                  </p>
                  <p
                    className={`munafa-heading ml-auto whitespace-nowrap text-right tabular-nums ${e.type === "sale" ? "text-positive" : "text-ink"}`}
                  >
                    {entrySign(e.type)}
                    {rs(e.amount)}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Goal({ data }: { data: LedgerData }) {
  const goal = goalProgress(data);
  if (!goal) return null;
  return (
    <section aria-label="Lakshya" className="mt-3 flex items-start gap-2.5 border-t border-line pt-4">
      <BrandIcon name="goal" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h2 className="munafa-action min-w-0 break-words">{goal.text}</h2>
          <p className="ml-auto whitespace-nowrap tabular-nums">
            <span className="munafa-action">{rs(goal.done)}</span>
            <span className="munafa-helper text-muted"> / {rs(goal.target)}</span>
          </p>
        </div>
        <div
          role="progressbar"
          aria-label={goal.text}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(goal.percent)}
          className="mt-2 h-2 overflow-hidden rounded-full bg-line"
        >
          <div className="h-full rounded-full bg-positive" style={{ width: `${goal.percent}%` }} />
        </div>
        <p className="munafa-helper mt-1 text-muted">{t.monthProfit}</p>
      </div>
    </section>
  );
}
