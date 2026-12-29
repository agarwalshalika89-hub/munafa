import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HomeView } from "@/components/home-view";
import { changeFromYesterday, dateRange, entriesOn, entrySign, goalProgress, todayState } from "@/lib/home";
import type { LedgerData, LedgerEntry } from "@/lib/ledger-view";

const TODAY = "2026-12-17";
const totals = (sales: number, costs: number) => ({ entry_date: TODAY, sales, costs, profit: sales - costs });
const entry = (id: string, type: LedgerEntry["type"], amount: number, more: Partial<LedgerEntry> = {}): LedgerEntry => ({
  id, entry_date: TODAY, type, item: null, quantity: null, unit: null, amount, counterparty: null, source: "voice", ...more,
});

/** The day on page 10 of the brand guidelines. */
const base: LedgerData = {
  vendor: { id: "v", name: "Raju", goal_text: "School fees", goal_amount: 15000 },
  today: TODAY,
  todayTotals: totals(1800, 600),
  yesterdayProfit: 1010,
  biggestCost: null,
  udhaar: { total: 0, people: [] },
  chart: [930, 1080, 920, 1150, 860, 1010, 1200].map((profit, i) => ({ date: `2026-12-${11 + i}`, profit, best: i === 6 })),
  tip: null,
  entries: [
    entry("1", "stock_purchase", 200, { item: "aloo" }),
    entry("2", "stock_purchase", 400, { item: "tel", source: "corrected" }),
    entry("3", "sale", 1800),
    entry("4", "sale", 999, { entry_date: "2026-12-16" }),
  ],
  monthProfit: 9500,
};

/** The page's text, tags stripped. */
const text = (data: Partial<LedgerData>) =>
  renderToStaticMarkup(createElement(HomeView, { data: { ...base, ...data } }))
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

describe("home sums", () => {
  it("compares with yesterday only when both days can be compared", () => {
    expect(changeFromYesterday(base)).toBe(190);
    expect(changeFromYesterday({ ...base, yesterdayProfit: null })).toBeNull();
    expect(changeFromYesterday({ ...base, todayTotals: null })).toBeNull();
    expect(changeFromYesterday({ ...base, todayTotals: totals(0, 300) })).toBeNull();
    expect(changeFromYesterday({ ...base, yesterdayProfit: -100 })).toBe(1300);
  });

  it("never calls a day without a sale a loss", () => {
    expect(todayState(null)).toBe("empty");
    expect(todayState(totals(0, 300))).toBe("costs-only");
    expect(todayState(totals(100, 300))).toBe("loss");
    expect(todayState(totals(300, 300))).toBe("profit");
  });

  it("lists only that day's entries, sales first", () => {
    expect(entriesOn(base.entries, TODAY).map((e) => e.id)).toEqual(["3", "1", "2"]);
  });

  it("signs sales and costs only", () => {
    expect([entrySign("sale"), entrySign("running_cost"), entrySign("wastage"), entrySign("udhaar_given")]).toEqual(["+", "−", "", ""]);
  });

  it("keeps the goal bar between 0 and 100%", () => {
    expect(goalProgress(base)?.percent).toBeCloseTo(63.3, 1);
    expect(goalProgress({ ...base, monthProfit: -500 })).toMatchObject({ done: -500, percent: 0 });
    expect(goalProgress({ ...base, monthProfit: 99999 })?.percent).toBe(100);
    expect(goalProgress({ ...base, vendor: { ...base.vendor, goal_amount: null } })).toBeNull();
    expect(goalProgress({ ...base, vendor: { ...base.vendor, goal_amount: 0 } })).toBeNull();
  });

  it("writes the week's dates, also across months", () => {
    expect(dateRange("2026-12-11", TODAY)).toBe("11 – 17 Dec");
    expect(dateRange("2026-11-28", "2026-12-04")).toBe("28 Nov – 4 Dec");
  });
});

describe("home screen", () => {
  it("shows the day from the brand guidelines", () => {
    const page = text({});
    for (const words of ["17 Dec", "Aaj ka munafa ₹1,200", "Bikri ₹1,800", "Kharcha ₹600", "Kal se ₹190 zyada", "+ ₹1,800", "− ₹200", "Tel badla gaya", "School fees ₹9,500 / ₹15,000"]) {
      expect(page.replace(/([+−])₹/g, "$1 ₹")).toContain(words);
    }
    // Every day has a date and a value, in words for screen readers.
    expect(page).toContain("11 Dec: ₹930");
    expect(page).toContain("Aaj: ₹1,200");
  });

  it("groups rupees the Indian way", () => {
    expect(text({ todayTotals: totals(125000, 0) })).toContain("₹1,25,000");
  });

  it("says loss, and kam", () => {
    const page = text({ todayTotals: totals(100, 600) });
    expect(page).toContain("Aaj ka nuksaan −₹500");
    expect(page).toContain("Kal se ₹1,510 kam");
  });

  it("shows costs, not a loss, before the first sale", () => {
    const page = text({ todayTotals: totals(0, 600) });
    expect(page).toContain("Aaj ka kharcha ₹600 Bikri abhi baaki hai Suno");
    expect(page).not.toMatch(/nuksaan|Kal se/);
  });

  it("handles a day, a week and a goal with no data", () => {
    const page = text({
      todayTotals: null,
      yesterdayProfit: null,
      entries: [],
      chart: base.chart.map((d) => ({ ...d, profit: null, best: false })),
      vendor: { ...base.vendor, goal_amount: null, goal_text: null },
    });
    expect(page).toContain("Aaj abhi koi entry nahi");
    expect(page).toContain("Aaj abhi kuch nahi likha.");
    expect(page).toContain("11 Dec: koi hisaab nahi");
    expect(page).not.toMatch(/Kal se|Lakshya|NaN|undefined/);
  });
});
