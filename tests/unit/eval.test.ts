import { describe, expect, it } from "vitest";
import { EVAL_CASES, type EvalCase } from "@/lib/eval-cases";
import { compareCase, type ActualEntry } from "@/lib/eval-compare";

const a = (type: string, amount: number | null, item: string | null = null, counterparty: string | null = null): ActualEntry => ({ type, amount, item, counterparty });

const caseOf = (over: Partial<EvalCase>): EvalCase => ({ id: 0, message: "", needs_clarification: false, entries: [], ...over });

describe("EVAL_CASES", () => {
  it("has 24 cases with unique ids", () => {
    expect(EVAL_CASES).toHaveLength(24);
    expect(new Set(EVAL_CASES.map((c) => c.id)).size).toBe(EVAL_CASES.length);
  });
});

describe("compareCase", () => {
  const case1 = EVAL_CASES.find((c) => c.id === 1)!;

  it("passes the same entries in any order, ignoring item case", () => {
    const r = compareCase(case1, {
      needs_clarification: false,
      entries: [a("sale", 1350), a("stock_purchase", 120, "tel"), a("stock_purchase", 300, "Aloo")],
    });
    expect(r).toEqual({ pass: true, differences: [] });
  });

  it("doesn't check items the expected answer leaves out", () => {
    const r = compareCase(case1, {
      needs_clarification: false,
      entries: [a("sale", 1350, "chaat"), a("stock_purchase", 120, "tel"), a("stock_purchase", 300, "aloo")],
    });
    expect(r.pass).toBe(true);
  });

  it("fails on an extra entry (e.g. a total)", () => {
    const case15 = EVAL_CASES.find((c) => c.id === 15)!;
    const r = compareCase(case15, {
      needs_clarification: false,
      entries: [a("stock_purchase", 100, "aloo"), a("stock_purchase", 100, "tel"), a("stock_purchase", 200)],
    });
    expect(r).toEqual({ pass: false, differences: ["extra: stock_purchase 200"] });
  });

  it("fails on a missing entry and a wrong amount", () => {
    const r = compareCase(case1, { needs_clarification: false, entries: [a("sale", 1350), a("stock_purchase", 300, "aloo"), a("stock_purchase", 12, "tel")] });
    expect(r.differences).toEqual(["missing: stock_purchase tel 120", "extra: stock_purchase tel 12"]);
  });

  it("reports a wrong item or counterparty", () => {
    const r = compareCase(
      caseOf({ entries: [{ type: "stock_purchase", amount: 250, item: "aloo" }, { type: "udhaar_given", amount: 200, counterparty: "Sharma ji" }] }),
      { needs_clarification: false, entries: [a("stock_purchase", 250, "potatoes"), a("udhaar_given", 200, null, "  sharma JI ")] },
    );
    expect(r.differences).toEqual(['stock_purchase 250: item expected "aloo", got "potatoes"']);
  });

  it("pairs duplicates by the best match", () => {
    const r = compareCase(
      caseOf({ entries: [{ type: "stock_purchase", amount: 100, item: "aloo" }, { type: "stock_purchase", amount: 100, item: "tel" }] }),
      { needs_clarification: false, entries: [a("stock_purchase", 100, "tel"), a("stock_purchase", 100, "aloo")] },
    );
    expect(r.pass).toBe(true);
  });

  it("checks needs_clarification, and only that when entries are left out", () => {
    const case6 = EVAL_CASES.find((c) => c.id === 6)!;
    expect(compareCase(case6, { needs_clarification: true, entries: [a("udhaar_given", 300)] }).pass).toBe(true);
    expect(compareCase(case6, { needs_clarification: false, entries: [] }).differences).toEqual([
      "needs_clarification expected true, got false",
    ]);
  });

  it("expects no entries and no question for a day with nothing to record", () => {
    const case14 = EVAL_CASES.find((c) => c.id === 14)!;
    expect(compareCase(case14, { needs_clarification: false, entries: [] }).pass).toBe(true);
    expect(compareCase(case14, { needs_clarification: true, entries: [] }).pass).toBe(false);
  });
});
