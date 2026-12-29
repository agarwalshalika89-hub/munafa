/**
 * Words, rupee and date formats for ledger entries. Pure, so server pages, the
 * browser and tests can all use them.
 */
import type { EntryType } from "./ledger";
import type { LedgerEntry } from "./ledger-view";

export type Lang = "hi" | "en";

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
export const DAY = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
export const DAY_NUM = new Intl.DateTimeFormat("en-IN", { day: "numeric", timeZone: "UTC" });

export const rs = (n: number) => `${n < 0 ? "−" : ""}₹${RUPEE.format(Math.abs(n))}`;
export const dateOf = (d: string) => new Date(`${d}T00:00:00Z`);
export const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------- entry labels and icons ----------

export type IconKind = "in" | "out" | "wastage" | "udhaar";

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
