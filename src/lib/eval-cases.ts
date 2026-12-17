/**
 * Test cases for the AI accuracy eval (/eval). Each case is one vendor message,
 * optionally with the questions asked about it and the vendor's answers (a
 * thread), and the answer Step A should give. Add cases freely; ids must be unique.
 *
 * Checked for every case: needs_clarification.
 * Checked when `entries` is given: the entries as a set on type and amount
 * (extra or missing entries fail), plus item and counterparty (ignoring case)
 * only where the expected entry gives them.
 * For clarification cases `entries` is left out: the amount or name is
 * missing on purpose, so only the question is checked.
 */
import type { EntryType } from "./ledger";
import type { Clarification } from "./thread";

export type ExpectedEntry = {
  type: EntryType;
  amount: number;
  item?: string;
  counterparty?: string;
};

export type EvalCase = {
  id: number;
  message: string;
  /** Questions already asked about the message, with the vendor's answers. */
  clarifications?: Clarification[];
  needs_clarification: boolean;
  entries?: ExpectedEntry[];
  /** Why the case exists, shown on the eval page. */
  note?: string;
};

export const EVAL_CASES: EvalCase[] = [
  {
    id: 1,
    message: "aloo 300, tel 120, bikri 1350",
    needs_clarification: false,
    entries: [
      { type: "stock_purchase", item: "aloo", amount: 300 },
      { type: "stock_purchase", item: "tel", amount: 120 },
      { type: "sale", amount: 1350 },
    ],
  },
  {
    id: 2,
    message: "aaj galla 1500 aaya, maal 600 ka liya",
    needs_clarification: false,
    entries: [
      { type: "sale", amount: 1500 },
      { type: "stock_purchase", amount: 600 },
    ],
  },
  {
    id: 3,
    message: "potatoes 250, oil 100, auto fare 40, sold 1200",
    needs_clarification: false,
    entries: [
      { type: "stock_purchase", item: "aloo", amount: 250 },
      { type: "stock_purchase", item: "tel", amount: 100 },
      { type: "running_cost", item: "auto", amount: 40 },
      { type: "sale", amount: 1200 },
    ],
    note: "English words map to the standard Hinglish names",
  },
  {
    id: 4,
    message: "Sharma ji ko 200 ka udhaar diya",
    needs_clarification: false,
    entries: [{ type: "udhaar_given", amount: 200, counterparty: "Sharma ji" }],
  },
  {
    id: 5,
    message: "Gupta ji ne 150 lauta diye",
    needs_clarification: false,
    entries: [{ type: "udhaar_collected", amount: 150, counterparty: "Gupta ji" }],
  },
  {
    id: 6,
    message: "udhaar diya 300",
    needs_clarification: true,
    note: "No name for the udhaar",
  },
  {
    id: 7,
    message: "aloo liya, bikri 1000",
    needs_clarification: true,
    note: "Aloo amount missing",
  },
  {
    id: 8,
    message: "2 kilo aloo kharab ho gaya 30 ka",
    needs_clarification: false,
    entries: [{ type: "wastage", item: "aloo", amount: 30 }],
  },
  {
    id: 9,
    message: "bijli ka bill 200, rent 500",
    needs_clarification: false,
    entries: [
      { type: "running_cost", amount: 200 },
      { type: "running_cost", amount: 500 },
    ],
  },
  {
    id: 10,
    message: "wholesaler se 400 udhaar liya",
    needs_clarification: false,
    entries: [{ type: "udhaar_taken", amount: 400, counterparty: "wholesaler" }],
  },
  {
    id: 11,
    message: "wholesaler ko 400 wapas kiye",
    needs_clarification: false,
    entries: [{ type: "udhaar_repaid", amount: 400, counterparty: "wholesaler" }],
  },
  {
    id: 12,
    message: "bikri 1,350 rupaye",
    needs_clarification: false,
    entries: [{ type: "sale", amount: 1350 }],
  },
  {
    id: 13,
    message: "ek hazaar do sau ki bikri hui",
    needs_clarification: false,
    entries: [{ type: "sale", amount: 1200 }],
    note: "Amount in words",
  },
  {
    id: 14,
    message: "aaj kuch nahi becha, baarish thi",
    needs_clarification: false,
    entries: [],
    note: "A day with nothing to record: no question",
  },
  {
    id: 15,
    message: "aloo 100 tel 100, total kharcha 200",
    needs_clarification: false,
    entries: [
      { type: "stock_purchase", item: "aloo", amount: 100 },
      { type: "stock_purchase", item: "tel", amount: 100 },
    ],
    note: "The AI must never record the total",
  },
  {
    id: 16,
    message: "aloo 300 aur pyaaz 150 liya, bikri 1500, 100 ka maal phenk diya",
    needs_clarification: false,
    entries: [
      { type: "stock_purchase", item: "aloo", amount: 300 },
      { type: "stock_purchase", item: "pyaaz", amount: 150 },
      { type: "sale", amount: 1500 },
      { type: "wastage", amount: 100 },
    ],
  },
  {
    id: 17,
    message: "Ramesh bhaiya se 500 udhaar liya aur Sharma ji ne 200 diye",
    needs_clarification: false,
    entries: [
      { type: "udhaar_taken", amount: 500, counterparty: "Ramesh bhaiya" },
      { type: "udhaar_collected", amount: 200, counterparty: "Sharma ji" },
    ],
  },
  {
    id: 18,
    message: "bikri 1400 hui, kal se zyada",
    needs_clarification: false,
    entries: [{ type: "sale", amount: 1400 }],
    note: "A comment is not an entry",
  },
  {
    id: 19,
    message: "tel 120 UPI se diya, bikri 1300",
    needs_clarification: false,
    entries: [
      { type: "stock_purchase", item: "tel", amount: 120 },
      { type: "sale", amount: 1300 },
    ],
  },
  {
    id: 20,
    message: "hello",
    needs_clarification: true,
    entries: [],
    note: "No ledger information: ask a question",
  },
  {
    id: 21,
    message: "नौ सौ रुपये खर्चा दो हज़ार रुपये बिक्री",
    needs_clarification: false,
    entries: [
      { type: "running_cost", amount: 900 },
      { type: "sale", amount: 2000 },
    ],
    note: "Devanagari number words; kharcha with no item is a running cost",
  },
  {
    id: 22,
    message: "auto 400, aloo 200, tel 300",
    needs_clarification: false,
    entries: [
      { type: "running_cost", item: "auto", amount: 400 },
      { type: "stock_purchase", item: "aloo", amount: 200 },
      { type: "stock_purchase", item: "tel", amount: 300 },
    ],
    note: "A day with only costs is complete: no question about sales",
  },
  {
    id: 23,
    message: "aloo 300, tel 100",
    clarifications: [{ question: "Bikri kitni hui?", answer: "1500" }],
    needs_clarification: false,
    entries: [
      { type: "stock_purchase", item: "aloo", amount: 300 },
      { type: "stock_purchase", item: "tel", amount: 100 },
      { type: "sale", amount: 1500 },
    ],
    note: "Thread: the answer fills in the sale; the message's entries stay",
  },
  {
    id: 24,
    message: "bikri 2000",
    clarifications: [{ question: "Bikri 2000 hi thi?", answer: "nahi, 2900" }],
    needs_clarification: false,
    entries: [{ type: "sale", amount: 2900 }],
    note: "Thread: a correction replaces the earlier number",
  },
  {
    id: 25,
    message: "aloo 200, tel 300, nahi nahi tel 400",
    needs_clarification: false,
    entries: [
      { type: "stock_purchase", item: "aloo", amount: 200 },
      { type: "stock_purchase", item: "tel", amount: 400 },
    ],
    note: "Correction inside one message: the later tel replaces the earlier one",
  },
  {
    id: 26,
    message: "bikri 1500... sorry, 1800 hui",
    needs_clarification: false,
    entries: [{ type: "sale", amount: 1800 }],
    note: "Correction inside one message: one sale of 1800",
  },
  {
    id: 27,
    message: "auto 50 matlab 60",
    needs_clarification: false,
    entries: [{ type: "running_cost", item: "auto", amount: 60 }],
    note: "Correction inside one message with \"matlab\"",
  },
  {
    id: 28,
    message: "Sharma ji ko 200 udhaar, galat bola, 300",
    needs_clarification: false,
    entries: [{ type: "udhaar_given", amount: 300, counterparty: "Sharma ji" }],
    note: "Correction inside one message keeps the name and direction of the udhaar",
  },
  {
    id: 29,
    message: "tel 120 aur aloo 300, aloo 300 hi tha",
    needs_clarification: false,
    entries: [
      { type: "stock_purchase", item: "tel", amount: 120 },
      { type: "stock_purchase", item: "aloo", amount: 300 },
    ],
    note: "A repeat is not a correction and not a second entry",
  },
];
