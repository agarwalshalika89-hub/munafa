import { describe, expect, it } from "vitest";
import { ExtractionError, SALE_QUESTION, normalise } from "@/lib/extract";

const entry = (over: Record<string, unknown> = {}) => ({
  type: "stock_purchase", item: "aloo", quantity: null, unit: null, amount: 300, counterparty: null, paid_by: null, ...over,
});
const input = (over: Record<string, unknown> = {}) => ({
  entries: [entry()], nothing_today: false, profit_mentioned: false, needs_clarification: false, question: null, ...over,
});

describe("normalise", () => {
  it("passes a clear answer through with no question", () => {
    expect(normalise(input({ question: "unused?" }))).toEqual({ entries: [entry()], needs_clarification: false, question: null });
  });

  it("asks about a missing amount, even if Claude didn't", () => {
    const r = normalise(input({ entries: [entry({ amount: null })] }));
    expect(r.needs_clarification).toBe(true);
    expect(r.question).toBe("aloo kitne ka tha?");
    expect(normalise(input({ entries: [entry({ item: null, amount: null })] })).question).toBe("Kitne rupaye the?");
  });

  it("asks who it was for udhaar without a name", () => {
    expect(normalise(input({ entries: [entry({ type: "udhaar_given" })] })).question).toBe("Kisko udhaar diya?");
    expect(normalise(input({ entries: [entry({ type: "udhaar_taken" })] })).question).toBe("Kiske saath udhaar tha?");
  });

  it("keeps Claude's own question", () => {
    const r = normalise(input({ entries: [entry({ amount: null })], needs_clarification: true, question: "Tel kitne ka tha?" }));
    expect(r.question).toBe("Tel kitne ka tha?");
  });

  it("asks a question when there are no entries (e.g. hello)", () => {
    const r = normalise(input({ entries: [] }));
    expect(r).toEqual({ entries: [], needs_clarification: true, question: "Aaj kya becha ya khareeda?" });
  });

  it("asks no question for a day with nothing to record", () => {
    const r = normalise(input({ entries: [], nothing_today: true, needs_clarification: true, question: "Kya hua?" }));
    expect(r).toEqual({ entries: [], needs_clarification: false, question: null });
  });

  it("ignores nothing_today when there are entries", () => {
    expect(normalise(input({ entries: [entry({ amount: null })], nothing_today: true })).needs_clarification).toBe(true);
  });

  it("asks for the sale when a sale's amount is missing", () => {
    expect(normalise(input({ entries: [entry({ type: "sale", item: null, amount: null })] })).question).toBe("Aaj ki bikri kitni hui?");
    expect(SALE_QUESTION).toBe("Aaj ki bikri kitni hui?");
  });

  it("asks for the sale when the vendor gave a profit but no sale", () => {
    // "aloo 300, munafa 2000": profit is never an entry.
    expect(normalise(input({ profit_mentioned: true }))).toEqual({ entries: [entry()], needs_clarification: true, question: SALE_QUESTION });
    // "munafa 2000" alone
    expect(normalise(input({ entries: [], profit_mentioned: true })).question).toBe(SALE_QUESTION);
    // With a sale amount there's nothing to ask.
    const withSale = [entry(), entry({ type: "sale", item: null, amount: 2300 })];
    expect(normalise(input({ entries: withSale, profit_mentioned: true })).needs_clarification).toBe(false);
  });

  it("asks nothing for a partial day: only costs, or only sales", () => {
    const costs = [entry({ type: "running_cost", item: "auto", amount: 400 }), entry({ amount: 200 }), entry({ item: "tel", amount: 300 })];
    expect(normalise(input({ entries: costs }))).toEqual({ entries: costs, needs_clarification: false, question: null });
    const sales = [entry({ type: "sale", item: null, amount: 1500 })];
    expect(normalise(input({ entries: sales })).needs_clarification).toBe(false);
  });

  describe("at most one question per message", () => {
    it("never asks again once a question has been asked, and keeps the best entries", () => {
      const entries = [entry(), entry({ item: "tel", amount: null }), entry({ type: "udhaar_given", counterparty: null })];
      const r = normalise(input({ entries, needs_clarification: true, question: "Tel kitne ka tha?" }), { questionsAsked: 1 });
      expect(r).toEqual({ entries, needs_clarification: false, question: null });
    });

    it("also after a profit with no sale, or nothing usable", () => {
      expect(normalise(input({ profit_mentioned: true }), { questionsAsked: 1 }).needs_clarification).toBe(false);
      expect(normalise(input({ entries: [] }), { questionsAsked: 2 })).toEqual({ entries: [], needs_clarification: false, question: null });
    });

    it("still asks on the first message", () => {
      expect(normalise(input({ entries: [entry({ amount: null })] }), { questionsAsked: 0 }).needs_clarification).toBe(true);
    });
  });

  it("rejects an unexpected shape", () => {
    expect(() => normalise({ entries: "none" })).toThrow(ExtractionError);
    expect(() => normalise(input({ entries: [entry({ type: "gift" })] }))).toThrow(ExtractionError);
  });
});
