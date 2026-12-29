/**
 * Pure helpers for the Home (Aaj) screen. No AI: every number is a row from
 * the database, or a plain sum or difference of such rows.
 */
import type { EntryType } from "./ledger";
import type { LedgerData, LedgerEntry } from "./ledger-view";
import { DAY, DAY_NUM, dateOf } from "./ledger-labels";

export type TodayState = "empty" | "costs-only" | "profit" | "loss";

/** Before today's first sale, costs alone are a partial day, never a loss. */
export function todayState(today: LedgerData["todayTotals"]): TodayState {
  if (!today) return "empty";
  if (today.sales <= 0) return "costs-only";
  return today.profit < 0 ? "loss" : "profit";
}

/** Today's profit minus yesterday's, or null when there is nothing fair to compare. */
export function changeFromYesterday(data: Pick<LedgerData, "todayTotals" | "yesterdayProfit">): number | null {
  if (!data.todayTotals || data.todayTotals.sales <= 0 || data.yesterdayProfit === null) return null;
  return data.todayTotals.profit - data.yesterdayProfit;
}

const ORDER: Partial<Record<EntryType, number>> = { sale: 0, stock_purchase: 1, running_cost: 1, wastage: 2 };

/** Today's entries: sales, then costs, wastage and udhaar. */
export function entriesOn(entries: LedgerEntry[], date: string): LedgerEntry[] {
  return entries
    .filter((e) => e.entry_date === date)
    .sort((a, b) => (ORDER[a.type] ?? 3) - (ORDER[b.type] ?? 3));
}

/** "+" for money in, "−" for costs. Wastage and udhaar get no sign: their row says what they are. */
export function entrySign(type: EntryType): "+" | "−" | "" {
  if (type === "sale") return "+";
  return type === "stock_purchase" || type === "running_cost" ? "−" : "";
}

/** The goal row, or null when the vendor has no goal. */
export function goalProgress(data: Pick<LedgerData, "vendor" | "monthProfit">) {
  const target = data.vendor.goal_amount;
  if (!target || target <= 0) return null;
  return {
    text: data.vendor.goal_text?.trim() || "Lakshya",
    done: data.monthProfit,
    target,
    percent: Math.min(100, Math.max(0, (data.monthProfit / target) * 100)),
  };
}

/** "11 – 17 Dec", or "28 Nov – 4 Dec" across months. */
export function dateRange(from: string, to: string): string {
  const start = from.slice(0, 7) === to.slice(0, 7) ? DAY_NUM : DAY;
  return `${start.format(dateOf(from))} – ${DAY.format(dateOf(to))}`;
}
