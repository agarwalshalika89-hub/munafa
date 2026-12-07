import type { Summary } from "./save";

const RUPEE = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

/** "₹1,350". Always positive; the sentence says whether it's profit or loss. */
const rs = (n: number) => `₹${RUPEE.format(Math.abs(n))}`;

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Fixed templates. Every number comes from the database, never from Claude.
 * Until today has a sale, costs alone are a normal partial day, not a loss:
 * the reply says the costs are noted and never says "nuksaan".
 */
export function buildReplies(s: Summary): { reply_hi: string; reply_en: string } {
  if (s.sales <= 0) {
    return s.costs > 0
      ? {
          reply_hi: `Kharcha ${rs(s.costs)} likh liya. Bikri baad mein bhej dijiye.`,
          reply_en: `Costs ${rs(s.costs)} noted. Send today's sales later.`,
        }
      : {
          reply_hi: "Likh liya. Bikri baad mein bhej dijiye.",
          reply_en: "Noted. Send today's sales later.",
        };
  }

  const hi: string[] = [];
  const en: string[] = [];

  const hiResult = s.profit >= 0 ? `munafa ${rs(s.profit)}` : `nuksaan ${rs(s.profit)}`;
  const enResult = s.profit >= 0 ? `profit ${rs(s.profit)}` : `loss ${rs(s.profit)}`;
  hi.push(`Aaj ki bikri ${rs(s.sales)}, kharcha ${rs(s.costs)}, ${hiResult}.`);
  en.push(`Today's sales ${rs(s.sales)}, costs ${rs(s.costs)}, ${enResult}.`);

  if (s.biggest_cost) {
    const { item, type, amount } = s.biggest_cost;
    const hiName = item ? capitalise(item) : type === "stock_purchase" ? "Maal" : "Dukaan ka kharcha";
    const enName = item ? capitalise(item) : type === "stock_purchase" ? "Stock" : "Running cost";
    hi.push(`Sabse bada kharcha: ${hiName} ${rs(amount)}.`);
    en.push(`Biggest cost: ${enName} ${rs(amount)}.`);
  }

  if (s.vs_yesterday) {
    const { change } = s.vs_yesterday;
    if (change > 0) {
      hi.push(`Kal se ${rs(change)} zyada munafa.`);
      en.push(`${rs(change)} more profit than yesterday.`);
    } else if (change < 0) {
      hi.push(`Kal se ${rs(change)} kam munafa.`);
      en.push(`${rs(change)} less profit than yesterday.`);
    } else {
      hi.push(`Kal jitna hi munafa.`);
      en.push(`Same profit as yesterday.`);
    }
  }

  return { reply_hi: hi.join(" "), reply_en: en.join(" ") };
}
