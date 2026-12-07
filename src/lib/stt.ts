import "server-only";
import { AUDIO_FORMATS, type AudioFormat } from "./audio";
import { serverEnv } from "./env";

/** Sarvam AI's synchronous speech-to-text (REST, multipart/form-data, up to 30 seconds). */
export const SARVAM_STT_URL = "https://api.sarvam.ai/speech-to-text";
const TIMEOUT_MS = 25_000;
/** Only saaras:v3 takes a `mode`; other models must not be sent one. */
const MODELS_WITH_MODE = new Set(["saaras:v3"]);

/** Why a call failed, safe to log: names, messages, codes. Never audio, transcripts or keys. */
export type SttErrorDetails = Record<string, unknown>;

/** Speech-to-text failed or heard nothing. `message` and `details` are logged; neither holds what was said. */
export class SttError extends Error {
  constructor(
    message: string,
    public empty = false,
    public details?: SttErrorDetails,
  ) {
    super(message);
  }
}

/**
 * Transcribe one voice note with Sarvam AI. The audio is sent and forgotten:
 * nothing is written to disk or storage.
 *
 * saaras:v3 with mode=codemix keeps Hinglish as spoken, in Latin letters
 * ("aloo 300 ka liya"), the way vendors type. `language_code=unknown` lets
 * Sarvam detect Hindi or English per note.
 */
export async function transcribe(audio: Uint8Array, format: AudioFormat): Promise<string> {
  const key = serverEnv.sarvamApiKey()?.trim();
  if (!key) throw new SttError("SARVAM_API_KEY is not set");
  // fetch throws a TypeError, with the header value in its message, for keys
  // with spaces, quotes, line breaks or non-ASCII characters from copy-paste.
  if (!/^[\x21-\x7e]+$/.test(key)) {
    throw new SttError("SARVAM_API_KEY has characters a header can't carry (check for spaces, quotes or line breaks)");
  }
  const model = serverEnv.sarvamSttModel();

  const { mime, ext } = AUDIO_FORMATS[format];
  const form = new FormData();
  // A File with a name and type; fetch writes the multipart Content-Type and boundary itself.
  form.append("file", new File([audio as BlobPart], `voice-note.${ext}`, { type: mime }));
  form.append("model", model);
  form.append("language_code", "unknown");
  if (MODELS_WITH_MODE.has(model)) form.append("mode", "codemix");

  let res: Response;
  try {
    res = await fetch(SARVAM_STT_URL, {
      method: "POST",
      headers: { "api-subscription-key": key },
      body: form,
      // Never cache or dedupe: Next.js wraps fetch in route handlers.
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new SttError("sarvam request failed", false, describeError(error, key));
  }

  if (!res.ok) {
    throw new SttError(`sarvam returned ${res.status}`, false, await sarvamError(res, key));
  }

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new SttError("sarvam returned invalid JSON");
  }
  const transcript = (body as { transcript?: unknown } | null)?.transcript;
  if (typeof transcript !== "string") throw new SttError("sarvam response has no transcript");
  const text = transcript.trim();
  if (!text) throw new SttError("sarvam heard nothing", true);
  return text;
}

/** Sarvam's own error (code and message; it never contains the audio), for the log. */
async function sarvamError(res: Response, key: string): Promise<SttErrorDetails> {
  const text = await res.text().catch(() => "");
  let error: unknown = text;
  try {
    const parsed = JSON.parse(text) as { error?: unknown };
    error = parsed?.error ?? parsed;
  } catch {
    // Not JSON: keep the text.
  }
  const fields = (typeof error === "object" && error !== null ? error : { message: error }) as Record<string, unknown>;
  const out: SttErrorDetails = { status: res.status };
  if (fields.code !== undefined) out.code = redact(String(fields.code), key);
  if (fields.message) out.message = redact(String(fields.message), key).slice(0, 300);
  if (fields.request_id !== undefined) out.request_id = String(fields.request_id);
  return out;
}

/**
 * name, message, code and cause of what fetch threw: "fetch failed" alone says
 * nothing; the cause says ENOTFOUND, ECONNRESET, a certificate problem, ...
 */
export function describeError(error: unknown, key = "", depth = 0): SttErrorDetails {
  if (!(error instanceof Error)) return { type: typeof error, value: redact(String(error), key).slice(0, 300) };
  const e = error as Error & Record<string, unknown>;
  const out: SttErrorDetails = { name: e.name, message: redact(e.message, key).slice(0, 300) };
  for (const field of ["code", "errno", "syscall", "hostname", "address", "port"]) {
    if (e[field] !== undefined) out[field] = e[field];
  }
  if (depth < 3) {
    if (e.cause !== undefined) out.cause = describeError(e.cause, key, depth + 1);
    if (Array.isArray(e.errors)) out.errors = e.errors.slice(0, 3).map((x) => describeError(x, key, depth + 1));
  }
  return out;
}

function redact(text: string, key: string): string {
  return key ? text.split(key).join("[SARVAM_API_KEY]") : text;
}
