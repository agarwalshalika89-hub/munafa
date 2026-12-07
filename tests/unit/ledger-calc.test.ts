import { describe, expect, it } from "vitest";
import { biggestCost, chartDays, lastNDays, monthStart, num, profitBetween, udhaarOwed } from "@/lib/ledger-calc";

describe("num", () => {
  it("reads Postgres numerics that arrive as strings", () => {
    expect(num("1350.50")).toBe(1350.5);
    expect(num(null)).toBe(0);
    expect(num("abc")).toBe(0);
  });
});

describe("lastNDays", () => {
  it("lists dates oldest first, ending today, across a month boundary", () => {
    expect(lastNDays("2026-03-02", 4)).toEqual(["2026-02-27", "2026-02-28", "2026-03-01", "2026-03-02"]);
  });
});

describe("monthStart", () => {
  it("gives the first of the month", () => {
    expect(monthStart("2026-12-07")).toBe("2026-12-01");
  });
});

describe("biggestCost", () => {
  it("groups items ignoring case and extra spaces", () => {
    const top = biggestCost([
      { type: "stock_purchase", item: "Aloo", amount: 200 },
      { type: "stock_purchase", item: " aloo ", amount: 100 },
      { type: "stock_purchase", item: "tel", amount: 250 },
      { type: "running_cost", item: "auto", amount: 50 },
    ]);
    expect(top).toEqual({ item: "Aloo", type: "stock_purchase", amount: 300, percent: 50 });
  });

  it("groups entries with no item by type", () => {
    const top = biggestCost([
      { type: "running_cost", item: null, amount: 60 },
      { type: "running_cost", item: "", amount: 60 },
      { type: "stock_purchase", item: "tel", amount: 100 },
    ]);
    expect(top).toMatchObject({ item: null, type: "running_cost", amount: 120 });
  });

  it("is null with no costs", () => {
    expect(biggestCost([])).toBeNull();
    expect(biggestCost([{ type: "stock_purchase", item: "aloo", amount: 0 }])).toBeNull();
  });
});

describe("chartDays", () => {
  const days = ["2026-12-05", "2026-12-06", "2026-12-07"];

  it("marks days with no row as null and the highest profit as best", () => {
    const out = chartDays(
      [
        { entry_date: "2026-12-05", sales: 0, costs: 0, profit: 400 },
        { entry_date: "2026-12-07", sales: 0, costs: 0, profit: 900 },
      ],
      days,
    );
    expect(out).toEqual([
      { date: "2026-12-05", profit: 400, best: false },
      { date: "2026-12-06", profit: null, best: false },
      { date: "2026-12-07", profit: 900, best: true },
    ]);
  });

  it("shows today as no data, not a loss, until today's first sale", () => {
    const totals = [
      { entry_date: "2026-12-06", sales: 0, costs: 300, profit: -300 },
      { entry_date: "2026-12-07", sales: 0, costs: 900, profit: -900 },
    ];
    const out = chartDays(totals, days, "2026-12-07");
    // An earlier day keeps its real number; only today waits for a sale.
    expect(out.map((d) => d.profit)).toEqual([null, -300, null]);
    const withSale = chartDays([{ entry_date: "2026-12-07", sales: 100, costs: 900, profit: -800 }], days, "2026-12-07");
    expect(withSale[2].profit).toBe(-800);
  });

  it("can pick a loss day as best when every day is a loss", () => {
    const out = chartDays([{ entry_date: "2026-12-06", sales: 0, costs: 0, profit: -50 }], days);
    expect(out.find((d) => d.best)?.date).toBe("2026-12-06");
  });

  it("has no best day with no rows", () => {
    expect(chartDays([], days).some((d) => d.best)).toBe(false);
  });
});

describe("profitBetween", () => {
  it("sums profit inside the range, inclusive", () => {
    const totals = [
      { entry_date: "2026-11-30", sales: 0, costs: 0, profit: 1000 },
      { entry_date: "2026-12-01", sales: 0, costs: 0, profit: 500 },
      { entry_date: "2026-12-07", sales: 0, costs: 0, profit: -100 },
    ];
    expect(profitBetween(totals, "2026-12-01", "2026-12-07")).toBe(400);
  });
});

describe("udhaarOwed", () => {
  it("keeps people who owe the vendor, largest first, with the total", () => {
    const out = udhaarOwed([
      { counterparty: "Sharma ji", owed_to_vendor: "200" },
      { counterparty: "Gupta ji", owed_to_vendor: 350 },
      { counterparty: "Verma ji", owed_to_vendor: 0 },
      { counterparty: "Wholesaler", owed_to_vendor: -400 },
      { counterparty: null, owed_to_vendor: 50 },
    ]);
    expect(out.total).toBe(600);
    expect(out.people).toEqual([
      { counterparty: "Gupta ji", amount: 350 },
      { counterparty: "Sharma ji", amount: 200 },
      { counterparty: "—", amount: 50 },
    ]);
  });
});
