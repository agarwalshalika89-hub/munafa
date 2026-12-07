/**
 * Pure helpers for the ledger page. No database, no AI: every number here is
 * a sum or comparison over rows read from the database.
 */
import { previousDay, type EntryType } from "./ledger";

export type DailyTotal = {
  entry_date: string;
  sales: number;
  costs: number;
  profit: number;
};

export type CostEntry = { type: EntryType; item: string | null; amount: number };

export type BiggestCost = {
  /** Display name: the item as first written, or null to use the type's fallback label. */
  item: string | null;
  type: EntryType;
  amount: number;
  /** Share of all costs in the same period, 0–100. */
  percent: number;
};

export type ChartDay = { date: string; profit: number | null; best: boolean };

/** A number from a database row. Postgres numerics may arrive as strings. */
export const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** YYYY-MM-DD dates ending at `today`, oldest first. */
export function lastNDays(today: string, n: number): string[] {
  const days = [today];
  while (days.length < n) days.unshift(previousDay(days[0]));
  return days;
}

/** First day of the month of a YYYY-MM-DD date. */
export function monthStart(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

/**
 * The item with the highest total cost. Items are grouped ignoring case and
 * extra spaces; entries without an item are grouped by their type.
 */
export function biggestCost(entries: CostEntry[]): BiggestCost | null {
  const groups = new Map<string, { item: string | null; type: EntryType; amount: number }>();
  let all = 0;
  for (const e of entries) {
    const amount = num(e.amount);
    all += amount;
    const name = e.item?.trim().replace(/\s+/g, " ") || null;
    const key = name ? `item:${name.toLowerCase()}` : `type:${e.type}`;
    const group = groups.get(key);
    if (group) group.amount += amount;
    else groups.set(key, { item: name, type: e.type, amount });
  }
  let top: { item: string | null; type: EntryType; amount: number } | null = null;
  for (const g of groups.values()) {
    if (!top || g.amount > top.amount) top = g;
  }
  if (!top || top.amount <= 0 || all <= 0) return null;
  return { ...top, percent: (top.amount / all) * 100 };
}

/** One bar per day; days without a row have profit null. The highest profit is marked best. */
export function chartDays(totals: DailyTotal[], days: string[], today?: string): ChartDay[] {
  const byDate = new Map(totals.map((t) => [t.entry_date, t]));
  const values = days.map((date) => {
    const row = byDate.get(date);
    // Today before its first sale is a partial day, not a loss: shown like a day with no row.
    if (!row || (date === today && num(row.sales) <= 0)) return { date, profit: null };
    return { date, profit: num(row.profit) };
  });
  const present = values.filter((d) => d.profit !== null) as { date: string; profit: number }[];
  const best = present.length
    ? present.reduce((a, b) => (b.profit > a.profit ? b : a)).date
    : null;
  return values.map((d) => ({ ...d, best: d.date === best }));
}

/** Sum of profit over rows with from <= entry_date <= to. */
export function profitBetween(totals: DailyTotal[], from: string, to: string): number {
  return totals
    .filter((t) => t.entry_date >= from && t.entry_date <= to)
    .reduce((sum, t) => sum + num(t.profit), 0);
}

export type UdhaarRow = { counterparty: string; amount: number };

/** Customers who owe the vendor, largest first, and their total. */
export function udhaarOwed(rows: { counterparty: string | null; owed_to_vendor: unknown }[]): {
  total: number;
  people: UdhaarRow[];
} {
  const people = rows
    .map((r) => ({ counterparty: r.counterparty?.trim() || "—", amount: num(r.owed_to_vendor) }))
    .filter((r) => r.amount > 0)
    .sort((a, b) => b.amount - a.amount);
  return { total: people.reduce((s, r) => s + r.amount, 0), people };
}
