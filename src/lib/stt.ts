import "server-only";
import { AUDIO_FORMATS, type AudioFormat } from "./audio";
import { serverEnv } from "./env";

export const SARVAM_STT_URL = "https://api.sarvam.ai/speech-to-text";
const TIMEOUT_MS = 25_000;


/** Speech-to-text failed or heard nothing. `message` is logged (no transcript in it). */
export class SttError extends Error {
  constructor(
    message: string,
    public empty = false,
  ) {
    super(message);
  }
}

/**
 * Transcribe one voice note with Sarvam AI. The audio is sent and forgotten:
 * nothing is written to disk or storage.
 *
 * saaras models take a `mode`; codemix keeps Hinglish as spoken, in Latin
 * letters ("aloo 300 ka liya"), the way vendors type. `language_code=unknown`
 * lets Sarvam detect Hindi or English per note.
 */
export async function transcribe(audio: Uint8Array, format: AudioFormat): Promise<string> {
  const key = serverEnv.sarvamApiKey();
  if (!key) throw new SttError("SARVAM_API_KEY is not set");
  const model = serverEnv.sarvamSttModel();

  const { mime, ext } = AUDIO_FORMATS[format];
  const form = new FormData();
  form.set("file", new Blob([audio as BlobPart], { type: mime }), `voice-note.${ext}`);
  form.set("model", model);
  form.set("language_code", "unknown");
  if (model.startsWith("saaras")) form.set("mode", "codemix");

  let res: Response;
  try {
    res = await fetch(SARVAM_STT_URL, {
      method: "POST",
      headers: { "api-subscription-key": key },
      body: form,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new SttError(`sarvam request failed: ${error instanceof Error ? error.name : "unknown"}`);
  }
  if (!res.ok) throw new SttError(`sarvam returned ${res.status}`);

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
