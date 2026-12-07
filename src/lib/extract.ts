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
      needs_clarification: { type: "boolean" },
      question: nullable({ type: "string" }),
    },
    required: ["entries", "nothing_today", "needs_clarification", "question"],
    additionalProperties: false,
  },
};

const toolOutputSchema = z.object({
  entries: z.array(extractedEntrySchema).max(50),
  // Optional so an older-shaped answer still parses; treated as false.
  nothing_today: z.boolean().optional(),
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

/** Ask Claude to turn one vendor message into entries. Claude never does arithmetic. */
export async function extractEntries(text: string): Promise<Extraction> {
  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: `Vendor's message:\n<message>\n${text}\n</message>` },
  ];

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
      return normalise(toolUse.input);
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
 * No entries means a question, unless Claude says the vendor clearly reported
 * a day with nothing sold or bought ("aaj kuch nahi becha").
 */
export function normalise(input: unknown): Extraction {
  const parsed = toolOutputSchema.safeParse(input);
  if (!parsed.success) {
    throw new ExtractionError("Claude returned entries in an unexpected shape. Please try again.");
  }
  const { entries } = parsed.data;
  const nothingToday = entries.length === 0 && parsed.data.nothing_today === true;
  let { needs_clarification, question } = parsed.data;

  const missingAmount = entries.find((e) => e.amount === null);
  const missingName = entries.find((e) => UDHAAR_TYPES.includes(e.type) && e.counterparty === null);

  if (missingAmount || missingName || (entries.length === 0 && !nothingToday)) {
    needs_clarification = true;
  }
  if (nothingToday) {
    needs_clarification = false;
  }
  if (needs_clarification && !question) {
    if (missingAmount) {
      question = missingAmount.item ? `${missingAmount.item} kitne ka tha?` : "Kitne rupaye the?";
    } else if (missingName) {
      question = missingName.type === "udhaar_given" ? "Kisko udhaar diya?" : "Kiske saath udhaar tha?";
    } else {
      question = "Aaj kya becha ya khareeda?";
    }
  }
  if (!needs_clarification) {
    question = null;
  }

  return { entries, needs_clarification, question };
}
