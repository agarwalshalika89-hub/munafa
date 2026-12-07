import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import {
  AUDIO_SECONDS_TOLERANCE,
  MAX_AUDIO_BYTES,
  MAX_AUDIO_SECONDS,
  NOT_HEARD,
  audioDurationSeconds,
  sniffAudioFormat,
} from "@/lib/audio";
import { ExtractionError, extractEntries } from "@/lib/extract";
import {
  DEMO_VENDOR_ID,
  MAX_ENTRIES,
  MAX_TEXT_LENGTH,
  MESSAGE_SOURCES,
  confirmedEntrySchema,
  todayInIndia,
  type ConfirmedEntry,
  type MessageSource,
} from "@/lib/ledger";
import { buildReplies } from "@/lib/reply";
import { SaveError, buildSummary, saveConfirmed } from "@/lib/save";
import { SttError, transcribe } from "@/lib/stt";

export const maxDuration = 60;

/** Text fields only, or text fields plus one voice note. */
const MAX_TEXT_BODY_BYTES = 64 * 1024;
const MAX_BODY_BYTES = MAX_AUDIO_BYTES + MAX_TEXT_BODY_BYTES;

/** Machine-readable reasons a voice note was refused, so the chat can explain it. */
type ErrorCode = "audio_too_large" | "audio_too_long" | "audio_format" | "not_heard";

class RequestError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
    public code?: ErrorCode,
  ) {
    super(message);
  }
}

/** Metadata only. Never log message text, transcripts or entries. */
function log(event: string, data: Record<string, unknown>) {
  console.info(JSON.stringify({ route: "/api/voice", event, ...data }));
}

function readString(form: FormData, name: string): string | null {
  const value = form.get(name);
  if (value === null) return null;
  if (typeof value !== "string") throw new RequestError(400, `${name} must be a text field`);
  return value;
}

function readText(form: FormData, name: string): string {
  const value = readString(form, name)?.trim();
  if (!value) throw new RequestError(400, `${name} is required`);
  if (value.length > MAX_TEXT_LENGTH) {
    throw new RequestError(400, `${name} is too long (max ${MAX_TEXT_LENGTH} characters)`);
  }
  return value;
}

function readSource(form: FormData): MessageSource {
  const value = readString(form, "source");
  if (value === null) return "typed";
  if (!(MESSAGE_SOURCES as readonly string[]).includes(value)) {
    throw new RequestError(400, "source must be voice or typed");
  }
  return value as MessageSource;
}

/** Check the voice note, then turn it into text with Sarvam. The audio is kept in memory only. */
async function readVoiceNote(file: Blob, meta: Record<string, unknown>): Promise<string> {
  meta.audio_bytes = file.size;
  if (file.size === 0) throw new RequestError(400, "audio is empty");
  if (file.size > MAX_AUDIO_BYTES) {
    throw new RequestError(413, "Voice note is too large (max 2 MB)", undefined, "audio_too_large");
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const format = sniffAudioFormat(bytes);
  meta.audio_format = format;
  if (!format) {
    throw new RequestError(415, "Unsupported audio format. Send WebM, Ogg/Opus or MP4/M4A.", undefined, "audio_format");
  }

  const seconds = audioDurationSeconds(bytes, format);
  meta.audio_seconds = seconds === null ? null : Math.round(seconds * 10) / 10;
  if (seconds !== null && seconds > MAX_AUDIO_SECONDS + AUDIO_SECONDS_TOLERANCE) {
    throw new RequestError(400, `Voice note is too long (max ${MAX_AUDIO_SECONDS} seconds)`, undefined, "audio_too_long");
  }

  const transcript = await transcribe(bytes, format);
  meta.transcript_length = transcript.length;
  return transcript.slice(0, MAX_TEXT_LENGTH);
}

function parseEntries(raw: string | null): ConfirmedEntry[] {
  if (!raw) throw new RequestError(400, "entries is required (a JSON array)");
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new RequestError(400, "entries is not valid JSON");
  }
  if (!Array.isArray(data)) throw new RequestError(400, "entries must be a JSON array");
  if (data.length === 0) throw new RequestError(400, "entries is empty: nothing to save");
  if (data.length > MAX_ENTRIES) throw new RequestError(400, `too many entries (max ${MAX_ENTRIES})`);

  const errors: { index: number; field: string; message: string }[] = [];
  const entries: ConfirmedEntry[] = [];
  data.forEach((item, index) => {
    const result = confirmedEntrySchema.safeParse(item);
    if (result.success) {
      entries.push(result.data);
    } else {
      for (const issue of result.error.issues) {
        errors.push({ index, field: issue.path.join(".") || "entry", message: issue.message });
      }
    }
  });
  if (errors.length > 0) {
    throw new RequestError(400, "Some entries are invalid. Nothing was saved.", errors);
  }
  return entries;
}

export async function POST(request: Request) {
  const started = Date.now();
  let meta: Record<string, unknown> = {};

  try {
    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
      throw new RequestError(415, "Send the request as multipart/form-data");
    }
    const length = Number(request.headers.get("content-length") ?? 0);
    if (length > MAX_BODY_BYTES) {
      throw new RequestError(413, "Request is too large (a voice note can be at most 2 MB)", undefined, "audio_too_large");
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw new RequestError(400, "Could not read the form data");
    }

    const channel = readString(form, "channel");
    const vendorId = readString(form, "vendor_id");
    meta = { channel, vendor_id: vendorId };

    if (channel === "whatsapp") {
      throw new RequestError(403, "The whatsapp channel is not enabled yet");
    }
    if (channel !== "web_demo") {
      throw new RequestError(400, "channel must be web_demo");
    }
    if (vendorId !== DEMO_VENDOR_ID) {
      throw new RequestError(403, "web_demo only accepts the demo vendor_id");
    }

    const confirmRaw = readString(form, "confirm");
    if (confirmRaw !== null && confirmRaw !== "true" && confirmRaw !== "false") {
      throw new RequestError(400, "confirm must be true or false");
    }
    const confirm = confirmRaw === "true";
    meta.step = confirm ? "confirm" : "extract";

    if (!confirm) {
      // Step A: read the message (a voice note goes through Sarvam first) with Claude. Save nothing.
      let text: string;
      let heard: string | null = null;
      const audio = form.get("audio");
      if (audio !== null) {
        if (!(audio instanceof Blob)) throw new RequestError(400, "audio must be a file");
        if (form.has("text")) throw new RequestError(400, "Send audio or text, not both");
        meta.input = "audio";
        // A spoken answer to a question is read together with the earlier message, as typed answers are.
        const previous = readString(form, "previous_text")?.trim();
        heard = await readVoiceNote(audio, meta);
        text = previous ? `${previous}. ${heard}`.slice(0, MAX_TEXT_LENGTH) : heard;
      } else {
        meta.input = "text";
        text = readText(form, "text");
      }
      meta.text_length = text.length;

      const result = await extractEntries(text);
      log("ok", { ...meta, entries: result.entries.length, needs_clarification: result.needs_clarification, ms: Date.now() - started });

      return NextResponse.json({
        transcript: text,
        ...(heard !== null ? { heard } : {}),
        entries: result.entries,
        needs_clarification: result.needs_clarification,
        question: result.question,
        saved: false,
      });
    }

    // Step B: validate, save, summarise. Claude is not called.
    const transcript = readText(form, "transcript");
    const entries = parseEntries(readString(form, "entries"));
    const source = readSource(form);
    meta.text_length = transcript.length;
    meta.entries = entries.length;
    meta.source = source;

    const today = todayInIndia();
    await saveConfirmed({ vendorId, channel, transcript, entries, entryDate: today, source });
    const summary = await buildSummary(vendorId, today);
    const { reply_hi, reply_en } = buildReplies(summary);

    log("ok", { ...meta, ms: Date.now() - started });

    return NextResponse.json({
      transcript,
      entries,
      saved: true,
      summary,
      reply_hi,
      reply_en,
    });
  } catch (error) {
    if (error instanceof RequestError) {
      log("rejected", { ...meta, status: error.status, reason: error.message });
      return NextResponse.json(
        { error: error.message, ...(error.code ? { code: error.code } : {}), ...(error.details ? { details: error.details } : {}) },
        { status: error.status },
      );
    }
    if (error instanceof SttError) {
      log(error.empty ? "stt_empty" : "stt_failed", { ...meta, reason: error.message, ...(error.details ? { error: error.details } : {}) });
      const code: ErrorCode = "not_heard";
      return NextResponse.json({ error: NOT_HEARD, code }, { status: error.empty ? 422 : 502 });
    }
    if (error instanceof ExtractionError) {
      log("extract_failed", { ...meta, reason: error.message });
      return NextResponse.json({ error: error.message }, { status: 502 });
    }
    if (error instanceof Anthropic.APIError) {
      log("claude_error", { ...meta, status: error.status ?? null, type: error.name });
      return NextResponse.json({ error: "Could not reach Claude. Please try again." }, { status: 502 });
    }
    if (error instanceof SaveError) {
      log("db_error", { ...meta, reason: error.message });
      return NextResponse.json({ error: error.publicMessage }, { status: 500 });
    }
    log("error", { ...meta, type: error instanceof Error ? error.name : typeof error, reason: error instanceof Error ? error.message : undefined });
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}
