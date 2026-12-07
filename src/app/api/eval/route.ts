import Anthropic from "@anthropic-ai/sdk";
import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { serverEnv } from "@/lib/env";
import { EVAL_CASES } from "@/lib/eval-cases";
import { compareCase } from "@/lib/eval-compare";
import { ExtractionError, extractEntries } from "@/lib/extract";

export const maxDuration = 60;

const MAX_BODY_BYTES = 2 * 1024;

const bodySchema = z
  .object({
    password: z.string().max(200),
    /** Omit to only check the password. */
    caseId: z.number().int().optional(),
  })
  .strict();

/** Metadata only. */
function log(event: string, data: Record<string, unknown> = {}) {
  console.info(JSON.stringify({ route: "/api/eval", event, ...data }));
}

const error = (status: number, message: string) => NextResponse.json({ error: message }, { status });

/** Constant-time comparison (hashing first makes the lengths equal). */
function passwordMatches(given: string, expected: string): boolean {
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * Runs Step A (extraction only) for ONE eval case and compares it with the
 * expected answer. Takes a case id, never free text, and never touches the
 * database. The /eval page calls this once per case, at most 3 at a time.
 */
export async function POST(request: Request) {
  const expected = serverEnv.evalPassword();
  if (!expected) return error(503, "The eval is turned off. Set EVAL_PASSWORD to turn it on.");

  if (!(request.headers.get("content-type") ?? "").includes("application/json")) return error(415, "Send JSON");
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return error(413, "Body too large");
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return error(400, "Body is not valid JSON");
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return error(400, "Send { password, caseId }");

  if (!passwordMatches(parsed.data.password, expected)) {
    log("rejected", { reason: "password" });
    return error(401, "Wrong password");
  }
  if (parsed.data.caseId === undefined) return NextResponse.json({ ok: true });

  const evalCase = EVAL_CASES.find((c) => c.id === parsed.data.caseId);
  if (!evalCase) return error(404, "No such case");

  const started = Date.now();
  try {
    const result = await extractEntries({ message: evalCase.message, clarifications: evalCase.clarifications ?? [] });
    const { pass, differences } = compareCase(evalCase, result);
    const ms = Date.now() - started;
    log("ok", { case: evalCase.id, pass, ms });
    return NextResponse.json({
      id: evalCase.id,
      pass,
      differences,
      ms,
      actual: { needs_clarification: result.needs_clarification, question: result.question, entries: result.entries },
    });
  } catch (e) {
    const message =
      e instanceof ExtractionError
        ? e.message
        : e instanceof Anthropic.APIError
          ? "Could not reach Claude."
          : "Something went wrong";
    log("failed", { case: evalCase.id, type: e instanceof Error ? e.name : typeof e });
    return error(502, message);
  }
}
