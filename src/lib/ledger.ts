import { z } from "zod";

export const DEMO_VENDOR_ID = "00000000-0000-0000-0000-000000000001";

export const MAX_TEXT_LENGTH = 1000;
export const MAX_ENTRIES = 50;

export const ENTRY_TYPES = [
  "sale",
  "stock_purchase",
  "running_cost",
  "wastage",
  "udhaar_given",
  "udhaar_collected",
  "udhaar_taken",
  "udhaar_repaid",
] as const;
export type EntryType = (typeof ENTRY_TYPES)[number];

export const PAID_BY = ["cash", "upi", "credit", "mixed"] as const;

export const UDHAAR_TYPES: readonly EntryType[] = [
  "udhaar_given",
  "udhaar_collected",
  "udhaar_taken",
  "udhaar_repaid",
];

/** How a message reached Step B. Saved as entries.source (the enum also has 'corrected'). */
export const MESSAGE_SOURCES = ["voice", "typed"] as const;
export type MessageSource = (typeof MESSAGE_SOURCES)[number];

export const COST_TYPES: readonly EntryType[] = ["stock_purchase", "running_cost"];

const optionalText = z
  .string()
  .trim()
  .max(100)
  .nullish()
  .transform((v) => (v ? v : null));

const fields = {
  type: z.enum(ENTRY_TYPES),
  item: optionalText,
  quantity: z.number().finite().nonnegative().nullish().transform((v) => v ?? null),
  unit: optionalText,
  counterparty: optionalText,
  paid_by: z.enum(PAID_BY).nullish().transform((v) => v ?? null),
};

/** An entry as Claude extracts it (Step A). Amount may be missing; the vendor is asked. */
export const extractedEntrySchema = z.object({
  ...fields,
  amount: z.number().finite().nonnegative().nullable(),
});
export type ExtractedEntry = z.infer<typeof extractedEntrySchema>;

/** An entry ready to save (Step B). */
export const confirmedEntrySchema = z
  .object({
    ...fields,
    amount: z.number({ error: "amount must be a number" }).finite().nonnegative(),
  })
  .refine((e) => !UDHAAR_TYPES.includes(e.type) || e.counterparty !== null, {
    message: "counterparty is required for udhaar entries",
    path: ["counterparty"],
  });
export type ConfirmedEntry = z.infer<typeof confirmedEntrySchema>;

const IST_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Today's date in India as YYYY-MM-DD. */
export function todayInIndia(now: Date = new Date()): string {
  return IST_DATE.format(now);
}

/** The calendar day before a YYYY-MM-DD date. */
export function previousDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
