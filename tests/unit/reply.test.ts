import { describe, expect, it } from "vitest";
import { buildReplies } from "@/lib/reply";
import type { Summary } from "@/lib/save";
import { summaryToHindiSpeech, todayProfitSpeech } from "@/lib/speech-hi";

const summary = (over: Partial<Summary> = {}): Summary => ({
  sales: 1350,
  costs: 470,
  profit: 880,
  biggest_cost: { type: "stock_purchase", item: "aloo", amount: 300 },
  vs_yesterday: { yesterday_profit: 760, change: 120 },
  ...over,
});

describe("buildReplies", () => {
  it("writes profit, biggest cost and change from yesterday", () => {
    expect(buildReplies(summary())).toEqual({
      reply_hi: "Aaj ki bikri ₹1,350, kharcha ₹470, munafa ₹880. Sabse bada kharcha: Aloo ₹300. Kal se ₹120 zyada munafa.",
      reply_en: "Today's sales ₹1,350, costs ₹470, profit ₹880. Biggest cost: Aloo ₹300. ₹120 more profit than yesterday.",
    });
  });

  it("says loss with a positive number", () => {
    const r = buildReplies(summary({ sales: 100, costs: 400, profit: -300, vs_yesterday: null }));
    expect(r.reply_hi).toContain("nuksaan ₹300.");
    expect(r.reply_en).toContain("loss ₹300.");
  });

  it("uses a fallback name when the biggest cost has no item", () => {
    expect(buildReplies(summary({ biggest_cost: { type: "stock_purchase", item: null, amount: 300 } })).reply_hi).toContain("Maal ₹300");
    expect(buildReplies(summary({ biggest_cost: { type: "running_cost", item: null, amount: 50 } })).reply_en).toContain("Running cost ₹50");
  });

  it("leaves out sentences with no data", () => {
    const r = buildReplies(summary({ biggest_cost: null, vs_yesterday: null }));
    expect(r.reply_hi).toBe("Aaj ki bikri ₹1,350, kharcha ₹470, munafa ₹880.");
  });

  it("handles less and same profit than yesterday", () => {
    expect(buildReplies(summary({ vs_yesterday: { yesterday_profit: 1000, change: -120 } })).reply_hi).toContain("Kal se ₹120 kam munafa.");
    expect(buildReplies(summary({ vs_yesterday: { yesterday_profit: 880, change: 0 } })).reply_en).toContain("Same profit as yesterday.");
  });

  it("uses Indian digit grouping", () => {
    expect(buildReplies(summary({ sales: 125000 })).reply_hi).toContain("₹1,25,000");
  });
});

describe("before today's first sale", () => {
  const costsOnly = summary({ sales: 0, costs: 900, profit: -900, vs_yesterday: { yesterday_profit: 760, change: -1660 } });

  it("notes the costs and asks for sales later, never saying nuksaan", () => {
    expect(buildReplies(costsOnly)).toEqual({
      reply_hi: "Kharcha ₹900 likh liya. Bikri baad mein bhej dijiye.",
      reply_en: "Costs ₹900 noted. Send today's sales later.",
    });
    expect(summaryToHindiSpeech(costsOnly)).toBe("खर्चा 900 रुपये लिख लिया। बिक्री बाद में भेज दीजिए।");
    expect(summaryToHindiSpeech(costsOnly)).not.toContain("नुकसान");
  });

  it("with only udhaar so far, just says it's noted", () => {
    const udhaarOnly = summary({ sales: 0, costs: 0, profit: 0, biggest_cost: null, vs_yesterday: null });
    expect(buildReplies(udhaarOnly).reply_hi).toBe("Likh liya. Bikri baad mein bhej dijiye.");
    expect(summaryToHindiSpeech(udhaarOnly)).toBe("लिख लिया। बिक्री बाद में भेज दीजिए।");
  });

  it("says nuksaan once there is a sale", () => {
    expect(buildReplies(summary({ sales: 100, costs: 900, profit: -800 })).reply_hi).toContain("nuksaan ₹800");
  });
});

describe("summaryToHindiSpeech", () => {
  it("speaks the same sentences in Devanagari", () => {
    expect(summaryToHindiSpeech(summary())).toBe(
      "आज की बिक्री 1,350 रुपये, खर्चा 470 रुपये, मुनाफ़ा 880 रुपये। सबसे बड़ा खर्चा आलू, 300 रुपये। कल से 120 रुपये ज़्यादा मुनाफ़ा।",
    );
  });

  it("says loss, less, same, and fallback names", () => {
    expect(summaryToHindiSpeech(summary({ profit: -300 }))).toContain("नुकसान 300 रुपये");
    expect(summaryToHindiSpeech(summary({ vs_yesterday: { yesterday_profit: 1000, change: -120 } }))).toContain("कल से 120 रुपये कम मुनाफ़ा।");
    expect(summaryToHindiSpeech(summary({ vs_yesterday: { yesterday_profit: 880, change: 0 } }))).toContain("कल जितना ही मुनाफ़ा।");
    expect(summaryToHindiSpeech(summary({ biggest_cost: { type: "running_cost", item: null, amount: 50 } }))).toContain("दुकान का खर्चा");
    expect(summaryToHindiSpeech(summary({ biggest_cost: { type: "stock_purchase", item: "Dhaniya-Pudina", amount: 40 } }))).toContain("धनिया पुदीना");
  });

  it("leaves unknown item names as written", () => {
    expect(summaryToHindiSpeech(summary({ biggest_cost: { type: "stock_purchase", item: "masala", amount: 40 } }))).toContain("masala");
  });
});

describe("todayProfitSpeech", () => {
  it("speaks today's profit, loss or no entry", () => {
    expect(todayProfitSpeech({ sales: 1400, costs: 500, profit: 900 })).toBe("आज का मुनाफ़ा 900 रुपये");
    expect(todayProfitSpeech({ sales: 450, costs: 500, profit: -50 })).toBe("आज का नुकसान 50 रुपये");
    expect(todayProfitSpeech(null)).toBe("आज अभी कोई एंट्री नहीं");
  });

  it("speaks today's costs, never a loss, before the first sale", () => {
    expect(todayProfitSpeech({ sales: 0, costs: 900, profit: -900 })).toBe("आज का खर्चा 900 रुपये। बिक्री अभी बाकी है");
  });
});
