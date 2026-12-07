import "server-only";
import { supabaseAdmin } from "./supabase-admin";
import { COST_TYPES, DEMO_VENDOR_ID, previousDay, todayInIndia, type EntryType } from "./ledger";
import {
  biggestCost,
  chartDays,
  lastNDays,
  monthStart,
  num,
  profitBetween,
  udhaarOwed,
  type BiggestCost,
  type ChartDay,
  type DailyTotal,
  type UdhaarRow,
} from "./ledger-calc";

export const ENTRY_DAYS = 30;
export const MAX_LEDGER_ENTRIES = 200;

export type LedgerEntry = {
  id: string;
  entry_date: string;
  type: EntryType;
  item: string | null;
  quantity: number | null;
  unit: string | null;
  amount: number;
  counterparty: string | null;
  source: string | null;
};

export type LedgerData = {
  vendor: { id: string; name: string; goal_text: string | null; goal_amount: number | null };
  today: string;
  /** Today's row from daily_totals, or null if there is none. */
  todayTotals: DailyTotal | null;
  /** Yesterday's profit, or null if there is no row for yesterday. */
  yesterdayProfit: number | null;
  biggestCost: BiggestCost | null;
  udhaar: { total: number; people: UdhaarRow[] };
  chart: ChartDay[];
  tip: { message_hi: string | null; message_en: string | null } | null;
  entries: LedgerEntry[];
  monthProfit: number;
};

/** Raised when the database fails. The message holds only an error code. */
export class LedgerReadError extends Error {}

/** Only the demo vendor is allowed until vendor access (link and PIN) exists. */
export function isAllowedVendor(vendorId: string): boolean {
  return vendorId === DEMO_VENDOR_ID;
}

/** Everything the ledger page shows. Returns null if the vendor is not allowed or does not exist. */
export async function getLedger(vendorId: string, today: string = todayInIndia()): Promise<LedgerData | null> {
  if (!isAllowedVendor(vendorId)) return null;

  const db = supabaseAdmin();
  const yesterday = previousDay(today);
  const week = lastNDays(today, 7);
  const weekStart = week[0];
  const month = monthStart(today);
  const totalsFrom = [month, weekStart, yesterday].sort()[0];
  const entriesFrom = lastNDays(today, ENTRY_DAYS)[0];

  const [vendor, totals, costs, udhaar, tip, entries] = await Promise.all([
    db.from("vendors").select("id, name, goal_text, goal_amount").eq("id", vendorId).maybeSingle(),
    db
      .from("daily_totals")
      .select("entry_date, sales, costs, profit")
      .eq("vendor_id", vendorId)
      .gte("entry_date", totalsFrom)
      .lte("entry_date", today),
    db
      .from("entries")
      .select("type, item, amount")
      .eq("vendor_id", vendorId)
      .in("type", [...COST_TYPES])
      .gte("entry_date", weekStart)
      .lte("entry_date", today),
    db.from("udhaar_balances").select("counterparty, owed_to_vendor").eq("vendor_id", vendorId),
    db
      .from("tips")
      .select("message_hi, message_en")
      .eq("vendor_id", vendorId)
      .order("week_start", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db
      .from("entries")
      .select("id, entry_date, type, item, quantity, unit, amount, counterparty, source")
      .eq("vendor_id", vendorId)
      .gte("entry_date", entriesFrom)
      .lte("entry_date", today)
      .order("entry_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(MAX_LEDGER_ENTRIES),
  ]);

  for (const [name, result] of Object.entries({ vendor, totals, costs, udhaar, tip, entries })) {
    if (result.error) throw new LedgerReadError(`${name} read failed: ${result.error.code}`);
  }
  if (!vendor.data) return null;

  const dailyTotals: DailyTotal[] = (totals.data ?? []).map((r) => ({
    entry_date: r.entry_date as string,
    sales: num(r.sales),
    costs: num(r.costs),
    profit: num(r.profit),
  }));
  const todayTotals = dailyTotals.find((t) => t.entry_date === today) ?? null;
  const yesterdayRow = dailyTotals.find((t) => t.entry_date === yesterday);

  return {
    vendor: {
      id: vendor.data.id as string,
      name: vendor.data.name as string,
      goal_text: (vendor.data.goal_text as string | null) ?? null,
      goal_amount: vendor.data.goal_amount === null ? null : num(vendor.data.goal_amount),
    },
    today,
    todayTotals,
    yesterdayProfit: yesterdayRow ? yesterdayRow.profit : null,
    biggestCost: biggestCost(
      (costs.data ?? []).map((r) => ({
        type: r.type as EntryType,
        item: (r.item as string | null) ?? null,
        amount: num(r.amount),
      })),
    ),
    udhaar: udhaarOwed(udhaar.data ?? []),
    chart: chartDays(dailyTotals, week, today),
    tip: tip.data
      ? {
          message_hi: (tip.data.message_hi as string | null) ?? null,
          message_en: (tip.data.message_en as string | null) ?? null,
        }
      : null,
    entries: (entries.data ?? []).map((r) => ({
      id: r.id as string,
      entry_date: r.entry_date as string,
      type: r.type as EntryType,
      item: (r.item as string | null) ?? null,
      quantity: r.quantity === null ? null : num(r.quantity),
      unit: (r.unit as string | null) ?? null,
      amount: num(r.amount),
      counterparty: (r.counterparty as string | null) ?? null,
      source: (r.source as string | null) ?? null,
    })),
    monthProfit: profitBetween(dailyTotals, month, today),
  };
}
