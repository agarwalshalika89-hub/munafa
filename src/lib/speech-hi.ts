/**
 * Hindi speech for the browser. Text is built in Devanagari, because hi-IN
 * voices read Devanagari far better than Romanised Hindi. Every number comes
 * from the database summary, never from Claude.
 */
import type { EntryType } from "./ledger";
import type { Summary } from "./save";

const RUPEE = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

/** "1,250 रुपये". Always positive; the sentence says profit or loss. */
const rupaye = (n: number) => `${RUPEE.format(Math.abs(n))} रुपये`;

/** Devanagari for the standard item names (see extract-prompt.ts). */
const ITEM_HI: Record<string, string> = {
  aloo: "आलू",
  tel: "तेल",
  "dhaniya-pudina": "धनिया पुदीना",
  auto: "ऑटो",
  chaat: "चाट",
  sabzi: "सब्ज़ी",
  doodh: "दूध",
  pyaaz: "प्याज़",
  tamatar: "टमाटर",
  bhada: "भाड़ा",
  kiraya: "किराया",
  bijli: "बिजली",
  gas: "गैस",
};

function itemHi(item: string | null, type: EntryType): string {
  if (item) {
    const key = item.trim().toLowerCase();
    // Unknown names are left as written; the voice reads them as best it can.
    return ITEM_HI[key] ?? item;
  }
  return type === "stock_purchase" ? "माल" : "दुकान का खर्चा";
}

/** The spoken version of reply_hi (src/lib/reply.ts), sentence for sentence. */
export function summaryToHindiSpeech(s: Summary): string {
  // No sale yet today: costs noted, never a loss (same as reply.ts).
  if (s.sales <= 0) {
    return s.costs > 0
      ? `खर्चा ${rupaye(s.costs)} लिख लिया। बिक्री बाद में भेज दीजिए।`
      : "लिख लिया। बिक्री बाद में भेज दीजिए।";
  }

  const parts: string[] = [];
  const result = s.profit >= 0 ? `मुनाफ़ा ${rupaye(s.profit)}` : `नुकसान ${rupaye(s.profit)}`;
  parts.push(`आज की बिक्री ${rupaye(s.sales)}, खर्चा ${rupaye(s.costs)}, ${result}।`);

  if (s.biggest_cost) {
    parts.push(`सबसे बड़ा खर्चा ${itemHi(s.biggest_cost.item, s.biggest_cost.type)}, ${rupaye(s.biggest_cost.amount)}।`);
  }

  if (s.vs_yesterday) {
    const { change } = s.vs_yesterday;
    if (change > 0) parts.push(`कल से ${rupaye(change)} ज़्यादा मुनाफ़ा।`);
    else if (change < 0) parts.push(`कल से ${rupaye(change)} कम मुनाफ़ा।`);
    else parts.push("कल जितना ही मुनाफ़ा।");
  }

  return parts.join(" ");
}

/** The ledger's "today" line, spoken. Before the first sale it's today's costs, never a loss. */
export function todayProfitSpeech(today: { sales: number; costs: number; profit: number } | null): string {
  if (today === null) return "आज अभी कोई एंट्री नहीं";
  if (today.sales <= 0) return `आज का खर्चा ${rupaye(today.costs)}। बिक्री अभी बाकी है`;
  return `आज का ${today.profit < 0 ? "नुकसान" : "मुनाफ़ा"} ${rupaye(today.profit)}`;
}

export const speechSupported = (): boolean =>
  typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;

/** Read Devanagari text aloud with a Hindi voice if the browser has one. */
export function speakHindi(text: string): void {
  if (!speechSupported()) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "hi-IN";
  const voice = window.speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith("hi"));
  if (voice) u.voice = voice;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
}
