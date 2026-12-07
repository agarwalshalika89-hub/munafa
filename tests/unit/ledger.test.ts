import { describe, expect, it } from "vitest";
import { confirmedEntrySchema, extractedEntrySchema, previousDay, todayInIndia } from "@/lib/ledger";

describe("todayInIndia", () => {
  it("is already the next day in India late in the UTC evening", () => {
    // 18:30 UTC is midnight in India (UTC+5:30).
    expect(todayInIndia(new Date("2026-12-07T18:29:59Z"))).toBe("2026-12-07");
    expect(todayInIndia(new Date("2026-12-07T18:30:00Z"))).toBe("2026-12-08");
  });

  it("rolls over the year", () => {
    expect(todayInIndia(new Date("2026-12-31T20:00:00Z"))).toBe("2027-01-01");
  });
});

describe("previousDay", () => {
  it("crosses months, years and leap days", () => {
    expect(previousDay("2026-03-01")).toBe("2026-02-28");
    expect(previousDay("2028-03-01")).toBe("2028-02-29");
    expect(previousDay("2027-01-01")).toBe("2026-12-31");
  });
});

const base = { type: "stock_purchase", item: "aloo", quantity: null, unit: null, amount: 300, counterparty: null, paid_by: null };

describe("confirmedEntrySchema", () => {
  it("accepts a valid entry and turns empty text into null", () => {
    const r = confirmedEntrySchema.parse({ ...base, item: "  ", unit: "" });
    expect(r.item).toBeNull();
    expect(r.unit).toBeNull();
  });

  it("fills missing optional fields with null", () => {
    expect(confirmedEntrySchema.parse({ type: "sale", amount: 1400 })).toEqual({
      type: "sale", item: null, quantity: null, unit: null, amount: 1400, counterparty: null, paid_by: null,
    });
  });

  it.each([
    ["a negative amount", { ...base, amount: -1 }],
    ["a missing amount", { ...base, amount: null }],
    ["an amount as text", { ...base, amount: "300" }],
    ["an unknown type", { ...base, type: "gift" }],
    ["an unknown paid_by", { ...base, paid_by: "cheque" }],
    ["an item over 100 characters", { ...base, item: "a".repeat(101) }],
  ])("rejects %s", (_, entry) => {
    expect(confirmedEntrySchema.safeParse(entry).success).toBe(false);
  });

  it("requires a name for udhaar entries", () => {
    const r = confirmedEntrySchema.safeParse({ ...base, type: "udhaar_given", counterparty: null });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].path).toEqual(["counterparty"]);
    expect(confirmedEntrySchema.safeParse({ ...base, type: "udhaar_given", counterparty: "Sharma ji" }).success).toBe(true);
  });
});

describe("extractedEntrySchema", () => {
  it("allows a missing amount (the vendor is asked)", () => {
    expect(extractedEntrySchema.safeParse({ ...base, amount: null }).success).toBe(true);
  });
});
