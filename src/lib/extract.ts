import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { serverEnv } from "./env";
import { EXTRACT_SYSTEM_PROMPT } from "./extract-prompt";
import {
  ENTRY_TYPES,
  PAID_BY,
  UDHAAR_TYPES,
  extractedEntrySchema,
  type ExtractedEntry,
} from "./ledger";
import { threadToPrompt, type Thread } from "./thread";

const TOOL_NAME = "record_entries";

const nullable = (schema: Record<string, unknown>) => ({
  anyOf: [schema, { type: "null" }],
});

const RECORD_ENTRIES_TOOL: Anthropic.Tool = {
  name: TOOL_NAME,
  description:
    "Record the ledger entries found in the vendor's message, and whether one short clarifying question is needed.",
  strict: true,
  input_schema: {
    type: "object",
    properties: {
      entries: {
        type: "array",
        items: {
          type: "object",
          properties: {
            type: { type: "string", enum: [...ENTRY_TYPES] },
            item: nullable({ type: "string" }),
            quantity: nullable({ type: "number" }),
            unit: nullable({ type: "string" }),
            amount: nullable({ type: "number" }),
            counterparty: nullable({ type: "string" }),
            paid_by: nullable({ type: "string", enum: [...PAID_BY] }),
          },
          required: ["type", "item", "quantity", "unit", "amount", "counterparty", "paid_by"],
          additionalProperties: false,
        },
      },
      nothing_today: { type: "boolean" },
      profit_mentioned: { type: "boolean" },
      needs_clarification: { type: "boolean" },
      question: nullable({ type: "string" }),
    },
    required: ["entries", "nothing_today", "profit_mentioned", "needs_clarification", "question"],
    additionalProperties: false,
  },
};

const toolOutputSchema = z.object({
  entries: z.array(extractedEntrySchema).max(50),
  // Optional so an older-shaped answer still parses; treated as false.
  nothing_today: z.boolean().optional(),
  profit_mentioned: z.boolean().optional(),
  needs_clarification: z.boolean(),
  question: z.string().trim().max(200).nullable(),
});

export type Extraction = {
  entries: ExtractedEntry[];
  needs_clarification: boolean;
  question: string | null;
};

/** Raised when Claude's answer can't be used. The message is safe to return to the client. */
export class ExtractionError extends Error {}

let client: Anthropic | null = null;
function anthropic(): Anthropic {
  if (!client) {
    client = new Anthropic({ apiKey: serverEnv.anthropicApiKey(), timeout: 45_000 });
  }
  return client;
}

export const SALE_QUESTION = "Aaj ki bikri kitni hui?";

/**
 * Ask Claude to turn one vendor message, with any questions asked about it and
 * their answers, into entries. Claude never does arithmetic.
 */
export async function extractEntries(thread: Thread): Promise<Extraction> {
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: threadToPrompt(thread) }];

  // tool_choice "auto": forcing a tool is rejected by some newer models, so the
  // prompt asks for the tool and we nudge once if it didn't come back.
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await anthropic().messages.create({
      model: serverEnv.anthropicModel(),
      max_tokens: 8000,
      system: EXTRACT_SYSTEM_PROMPT,
      tools: [RECORD_ENTRIES_TOOL],
      tool_choice: { type: "auto" },
      messages,
    });

    if (response.stop_reason === "refusal") {
      throw new ExtractionError("Claude declined to read this message.");
    }
    if (response.stop_reason === "max_tokens") {
      throw new ExtractionError("Claude's answer was cut off. Try a shorter message.");
    }

    const toolUse = response.content.find(
      (block): block is Anthropic.ToolUseBlock =>
        block.type === "tool_use" && block.name === TOOL_NAME,
    );
    if (toolUse) {
      return normalise(toolUse.input, { questionsAsked: thread.clarifications.length });
    }

    messages.push(
      { role: "assistant", content: response.content },
      { role: "user", content: `Please call the ${TOOL_NAME} tool now.` },
    );
  }

  throw new ExtractionError("Claude did not return entries. Please try again.");
}

/**
 * Check Claude's tool input and enforce the clarification rules in code too.
 * - At most ONE question per message: once a question has been asked in this
 *   thread, there is never another. The best entries come back, and any amount
 *   still missing is filled in on the read-back card.
 * - Otherwise a missing amount or udhaar name means a question.
 * - No entries means a question, unless Claude says the vendor clearly reported
 *   a day with nothing sold or bought ("aaj kuch nahi becha").
 * - A profit with no sale amount means asking for the sale. Profit is never an
 *   entry. Partial days (only costs, or only sales) need no question.
 */
export function normalise(input: unknown, { questionsAsked = 0 }: { questionsAsked?: number } = {}): Extraction {
  const parsed = toolOutputSchema.safeParse(input);
  if (!parsed.success) {
    throw new ExtractionError("Claude returned entries in an unexpected shape. Please try again.");
  }
  const { entries } = parsed.data;
  const nothingToday = entries.length === 0 && parsed.data.nothing_today === true;
  let { needs_clarification, question } = parsed.data;

  const missingAmount = entries.find((e) => e.amount === null);
  const missingName = entries.find((e) => UDHAAR_TYPES.includes(e.type) && e.counterparty === null);
  const profitWithoutSale = parsed.data.profit_mentioned === true && !entries.some((e) => e.type === "sale" && e.amount !== null);

  if (missingAmount || missingName || profitWithoutSale || (entries.length === 0 && !nothingToday)) {
    needs_clarification = true;
  }
  if (nothingToday || questionsAsked > 0) {
    needs_clarification = false;
  }
  if (needs_clarification && !question) {
    if (missingAmount) {
      question = missingAmount.type === "sale" ? SALE_QUESTION : missingAmount.item ? `${missingAmount.item} kitne ka tha?` : "Kitne rupaye the?";
    } else if (missingName) {
      question = missingName.type === "udhaar_given" ? "Kisko udhaar diya?" : "Kiske saath udhaar tha?";
    } else if (profitWithoutSale) {
      question = SALE_QUESTION;
    } else {
      question = "Aaj kya becha ya khareeda?";
    }
  }
  if (!needs_clarification) {
    question = null;
  }

  return { entries, needs_clarification, question };
}
