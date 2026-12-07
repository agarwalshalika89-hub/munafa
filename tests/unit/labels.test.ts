import { describe, expect, it } from "vitest";
import { T, entryLabel, iconKind, rs, udhaarNote } from "@/components/ledger-view";

const hi = T.hi;
const en = T.en;
const e = (type: Parameters<typeof iconKind>[0], item: string | null = null, counterparty: string | null = null) => ({ type, item, counterparty });

describe("entryLabel", () => {
  it("uses the item, capitalised", () => {
    expect(entryLabel(e("stock_purchase", "aloo"), hi)).toBe("Aloo");
  });

  it("falls back by type when there is no item", () => {
    expect(entryLabel(e("sale"), hi)).toBe("Bikri");
    expect(entryLabel(e("stock_purchase"), hi)).toBe("Maal");
    expect(entryLabel(e("running_cost"), hi)).toBe("Kharcha");
    expect(entryLabel(e("wastage"), hi)).toBe("Kharab maal");
    expect(entryLabel(e("sale"), en)).toBe("Sale");
  });

  it("uses the person's name for udhaar with no item", () => {
    expect(entryLabel(e("udhaar_given", null, "Gupta ji"), hi)).toBe("Gupta ji");
    expect(entryLabel(e("udhaar_given"), hi)).toBe("Udhaar");
  });
});

describe("udhaarNote", () => {
  it("says which way the money went", () => {
    expect(udhaarNote(e("udhaar_given", null, "Gupta ji"), hi)).toBe("udhaar diya");
    expect(udhaarNote(e("udhaar_collected", null, "Sharma ji"), hi)).toBe("wapas mila");
    expect(udhaarNote(e("udhaar_taken", null, "Wholesaler"), en)).toBe("borrowed");
    expect(udhaarNote(e("udhaar_repaid", null, "Wholesaler"), en)).toBe("repaid");
  });

  it("names the person when the label is the item", () => {
    expect(udhaarNote(e("udhaar_given", "chaat", "Gupta ji"), hi)).toBe("Gupta ji · udhaar diya");
  });

  it("is null for other entries", () => {
    expect(udhaarNote(e("sale"), hi)).toBeNull();
  });
});

describe("iconKind and rs", () => {
  it("groups entry types", () => {
    expect(iconKind("sale")).toBe("in");
    expect(iconKind("running_cost")).toBe("out");
    expect(iconKind("wastage")).toBe("wastage");
    expect(iconKind("udhaar_repaid")).toBe("udhaar");
  });

  it("formats full rupee amounts, never compact", () => {
    expect(rs(1080)).toBe("₹1,080");
    expect(rs(-1080)).toBe("−₹1,080");
    expect(rs(125000)).toBe("₹1,25,000");
  });
});
