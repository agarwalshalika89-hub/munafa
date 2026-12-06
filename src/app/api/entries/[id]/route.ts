import { NextResponse } from "next/server";
import { z } from "zod";
import { DEMO_VENDOR_ID } from "@/lib/ledger";
import { supabaseAdmin } from "@/lib/supabase-admin";

const MAX_BODY_BYTES = 4 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const patchSchema = z
  .object({
    item: z
      .string()
      .trim()
      .max(100, "item is too long (max 100 characters)")
      .nullish()
      .transform((v) => (v ? v : null)),
    amount: z.number({ error: "amount must be a number" }).finite("amount must be a number").nonnegative("amount must be 0 or more"),
  })
  .partial()
  .strict()
  .refine((v) => v.item !== undefined || v.amount !== undefined, { message: "Send item or amount" });

/** Metadata only. Never log item names or amounts. */
function log(event: string, data: Record<string, unknown>) {
  console.info(JSON.stringify({ route: "/api/entries/[id]", event, ...data }));
}

const error = (status: number, message: string) => NextResponse.json({ error: message }, { status });

/**
 * Checks the id and that the entry belongs to the allowed vendor.
 * Until vendor access (link and PIN) exists, only the demo vendor's entries can be changed.
 */
async function findAllowedEntry(id: string): Promise<NextResponse | null> {
  if (!UUID.test(id)) return error(400, "Invalid entry id");
  const { data, error: dbError } = await supabaseAdmin()
    .from("entries")
    .select("id, vendor_id")
    .eq("id", id)
    .maybeSingle();
  if (dbError) {
    log("db_error", { op: "lookup", code: dbError.code });
    return error(500, "Could not read the entry.");
  }
  if (!data || data.vendor_id !== DEMO_VENDOR_ID) return error(404, "Entry not found");
  return null;
}

export async function PATCH(request: Request, ctx: RouteContext<"/api/entries/[id]">) {
  const { id } = await ctx.params;

  if (!(request.headers.get("content-type") ?? "").includes("application/json")) {
    return error(415, "Send JSON");
  }
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return error(413, "Body too large");
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return error(400, "Body is not valid JSON");
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return error(400, parsed.error.issues[0]?.message ?? "Invalid body");

  const denied = await findAllowedEntry(id);
  if (denied) return denied;

  const changes: Record<string, unknown> = { source: "corrected" };
  if (parsed.data.item !== undefined) changes.item = parsed.data.item;
  if (parsed.data.amount !== undefined) changes.amount = parsed.data.amount;

  const { data, error: dbError } = await supabaseAdmin()
    .from("entries")
    .update(changes)
    .eq("id", id)
    .eq("vendor_id", DEMO_VENDOR_ID)
    .select("id, entry_date, type, item, quantity, unit, amount, counterparty, source")
    .maybeSingle();
  if (dbError) {
    log("db_error", { op: "update", code: dbError.code });
    return error(500, "Could not save the change.");
  }
  if (!data) return error(404, "Entry not found");

  log("updated", { fields: Object.keys(changes) });
  return NextResponse.json({ entry: data });
}

export async function DELETE(_request: Request, ctx: RouteContext<"/api/entries/[id]">) {
  const { id } = await ctx.params;

  const denied = await findAllowedEntry(id);
  if (denied) return denied;

  const { data, error: dbError } = await supabaseAdmin()
    .from("entries")
    .delete()
    .eq("id", id)
    .eq("vendor_id", DEMO_VENDOR_ID)
    .select("id");
  if (dbError) {
    log("db_error", { op: "delete", code: dbError.code });
    return error(500, "Could not delete the entry.");
  }
  if (!data || data.length === 0) return error(404, "Entry not found");

  log("deleted", {});
  return NextResponse.json({ deleted: true });
}
