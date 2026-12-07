import { describe, expect, it } from "vitest";
import { ExtractionError, normalise } from "@/lib/extract";

const entry = (over: Record<string, unknown> = {}) => ({
  type: "stock_purchase", item: "aloo", quantity: null, unit: null, amount: 300, counterparty: null, paid_by: null, ...over,
});
const input = (over: Record<string, unknown> = {}) => ({
  entries: [entry()], nothing_today: false, needs_clarification: false, question: null, ...over,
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

  it("rejects an unexpected shape", () => {
    expect(() => normalise({ entries: "none" })).toThrow(ExtractionError);
    expect(() => normalise(input({ entries: [entry({ type: "gift" })] }))).toThrow(ExtractionError);
  });
});
