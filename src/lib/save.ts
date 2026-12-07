import "server-only";
import { supabaseAdmin } from "./supabase-admin";
import { COST_TYPES, previousDay, todayInIndia, type ConfirmedEntry, type EntryType, type MessageSource } from "./ledger";

export type BiggestCost = { type: EntryType; item: string | null; amount: number };

export type Summary = {
  sales: number;
  costs: number;
  profit: number;
  biggest_cost: BiggestCost | null;
  vs_yesterday: { yesterday_profit: number; change: number } | null;
};

/** Raised when the database fails. `message` is logged; `publicMessage` is returned. */
export class SaveError extends Error {
  constructor(
    message: string,
    public publicMessage = "Could not save to the database. Nothing was saved.",
  ) {
    super(message);
  }
}

const SAVED_BUT_NO_SUMMARY = "Entries were saved, but the summary could not be read.";

const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** Insert one voice_notes row and its entries. Returns the voice note id. The audio is never stored, so audio_url stays empty. */
export async function saveConfirmed(params: {
  vendorId: string;
  channel: "web_demo";
  transcript: string;
  entries: ConfirmedEntry[];
  entryDate: string;
  source: MessageSource;
}): Promise<string> {
  const db = supabaseAdmin();

  const { data: note, error: noteError } = await db
    .from("voice_notes")
    .insert({
      vendor_id: params.vendorId,
      channel: params.channel,
      transcript: params.transcript,
      status: "confirmed",
    })
    .select("id")
    .single();
  if (noteError || !note) {
    throw new SaveError(`voice_notes insert failed: ${noteError?.code ?? "no row"}`);
  }

  if (params.entries.length > 0) {
    const rows = params.entries.map((e) => ({
      vendor_id: params.vendorId,
      entry_date: params.entryDate,
      type: e.type,
      item: e.item,
      quantity: e.quantity,
      unit: e.unit,
      amount: e.amount,
      counterparty: e.counterparty,
      paid_by: e.paid_by,
      source: params.source,
      voice_note_id: note.id,
    }));
    const { error: entriesError } = await db.from("entries").insert(rows);
    if (entriesError) {
      // No transaction across two inserts: remove the orphan voice note.
      await db.from("voice_notes").delete().eq("id", note.id);
      throw new SaveError(`entries insert failed: ${entriesError.code}`);
    }
  }

  return note.id as string;
}

/** Today's totals from daily_totals, compared with yesterday, plus today's biggest cost. */
export async function buildSummary(vendorId: string, today: string = todayInIndia()): Promise<Summary> {
  const db = supabaseAdmin();
  const yesterday = previousDay(today);

  const [totals, biggest] = await Promise.all([
    db
      .from("daily_totals")
      .select("entry_date, sales, costs, profit")
      .eq("vendor_id", vendorId)
      .in("entry_date", [today, yesterday]),
    db
      .from("entries")
      .select("type, item, amount")
      .eq("vendor_id", vendorId)
      .eq("entry_date", today)
      .in("type", [...COST_TYPES])
      .order("amount", { ascending: false })
      .limit(1),
  ]);
  if (totals.error) throw new SaveError(`daily_totals read failed: ${totals.error.code}`, SAVED_BUT_NO_SUMMARY);
  if (biggest.error) throw new SaveError(`biggest cost read failed: ${biggest.error.code}`, SAVED_BUT_NO_SUMMARY);

  const todayRow = totals.data.find((r) => r.entry_date === today);
  const yesterdayRow = totals.data.find((r) => r.entry_date === yesterday);

  const profit = num(todayRow?.profit);
  const top = biggest.data[0];

  return {
    sales: num(todayRow?.sales),
    costs: num(todayRow?.costs),
    profit,
    biggest_cost: top
      ? { type: top.type as EntryType, item: (top.item as string | null) ?? null, amount: num(top.amount) }
      : null,
    vs_yesterday: yesterdayRow
      ? { yesterday_profit: num(yesterdayRow.profit), change: profit - num(yesterdayRow.profit) }
      : null,
  };
}
