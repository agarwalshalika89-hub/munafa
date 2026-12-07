import { z } from "zod";
import { MAX_TEXT_LENGTH } from "./ledger";

/**
 * A vendor's message and the clarifying question(s) asked about it, with the
 * answers. Step A reads the whole thread, so an answer is never glued onto the
 * original text. Used by the route, the extraction and the chat.
 */

export const MAX_QUESTION_LENGTH = 200;
/** Only one question is ever asked per message; a few more are accepted, not needed. */
export const MAX_CLARIFICATIONS = 3;
/** voice_notes.transcript holds the whole thread as text (see threadToTranscript). */
export const MAX_TRANSCRIPT_LENGTH = 3000;

export type Clarification = { question: string; answer: string };
export type Thread = { message: string; clarifications: Clarification[] };

const text = (max: number) => z.string().trim().min(1).max(max);

/**
 * The `thread` form field sent with an answer: the thread so far, plus the
 * question now being answered. The answer itself is the request's text or audio.
 */
export const threadContextSchema = z
  .object({
    message: text(MAX_TEXT_LENGTH),
    clarifications: z
      .array(z.object({ question: text(MAX_QUESTION_LENGTH), answer: text(MAX_TEXT_LENGTH) }).strict())
      .max(MAX_CLARIFICATIONS - 1),
    question: text(MAX_QUESTION_LENGTH),
  })
  .strict();
export type ThreadContext = z.infer<typeof threadContextSchema>;

/** The thread after the newest answer. */
export function answerThread(context: ThreadContext, answer: string): Thread {
  return {
    message: context.message,
    clarifications: [...context.clarifications, { question: context.question, answer }],
  };
}

/** Plain text saved as voice_notes.transcript: the message, then each question and answer. */
export function threadToTranscript(thread: Thread): string {
  const lines = [thread.message];
  for (const c of thread.clarifications) lines.push(`Sawaal: ${c.question}`, `Jawab: ${c.answer}`);
  return lines.join("\n").slice(0, MAX_TRANSCRIPT_LENGTH);
}

/** Text from the vendor can't close or open the tags Claude reads. */
const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** What Claude reads: the original message, then each question and answer in order. */
export function threadToPrompt(thread: Thread): string {
  const parts = [`Vendor's message:\n<message>\n${escape(thread.message)}\n</message>`];
  thread.clarifications.forEach((c, i) => {
    parts.push(
      `Clarification ${i + 1}:\n<question>${escape(c.question)}</question>\n<answer>\n${escape(c.answer)}\n</answer>`,
    );
  });
  return parts.join("\n\n");
}
