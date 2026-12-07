import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { blob, mp4, oggOpus, wav, webm } from "../helpers/audio-fixtures";
import { createFakeDb, type FakeDb } from "../helpers/fake-supabase-client";

let db: FakeDb;
vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: () => db.client }));

const extractEntries = vi.fn();
vi.mock("@/lib/extract", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/extract")>()),
  extractEntries: (thread: unknown) => extractEntries(thread),
}));

const { POST } = await import("@/app/api/voice/route");
const { ExtractionError } = await import("@/lib/extract");
const Anthropic = (await import("@anthropic-ai/sdk")).default;
const { todayInIndia } = await import("@/lib/ledger");
const { SARVAM_STT_URL } = await import("@/lib/stt");
const { NOT_HEARD } = await import("@/lib/audio");

const DEMO = "00000000-0000-0000-0000-000000000001";
/** What extractEntries gets for a new message with no questions asked. */
const single = (message: string) => ({ message, clarifications: [] });

function req(fields: Record<string, string | Blob>, init: RequestInit = {}) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return new Request("http://test/api/voice", { method: "POST", body: form, ...init });
}
const stepA = (over: Record<string, string> = {}) => req({ vendor_id: DEMO, channel: "web_demo", text: "aloo 300, bikri 1350", ...over });

const entry = (over: Record<string, unknown> = {}) => ({
  type: "stock_purchase", item: "aloo", quantity: null, unit: null, amount: 300, counterparty: null, paid_by: null, ...over,
});
const stepB = (entries: unknown, over: Record<string, string> = {}) =>
  req({ vendor_id: DEMO, channel: "web_demo", confirm: "true", transcript: "aloo 300, bikri 1350", entries: JSON.stringify(entries), ...over });

/** Node's own fetch, before any test replaces it. */
const realFetch = globalThis.fetch;

/** Sarvam's speech-to-text, mocked at fetch. Nothing leaves the test. */
const sarvam = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const sarvamSays = (transcript: string) =>
  sarvam.mockResolvedValue(Response.json({ request_id: "req_1", transcript, language_code: "hi-IN" }));
const sentToSarvam = () => {
  const [url, init] = sarvam.mock.calls[0];
  return { url, headers: new Headers(init.headers), form: init.body as FormData };
};

const HEARD = "aaj aloo 280 ka liya, tel 110, bikri 1400 hui";
const voice = (audio: Blob | string, over: Record<string, string> = {}) =>
  req({ vendor_id: DEMO, channel: "web_demo", audio, ...over });
const webmNote = (seconds = 8) => blob(webm(seconds), "audio/webm;codecs=opus");

let logs: string[];
beforeEach(() => {
  db = createFakeDb({ daily_totals: [] });
  extractEntries.mockReset();
  sarvam.mockReset();
  vi.stubGlobal("fetch", sarvam);
  vi.stubEnv("SARVAM_API_KEY", "test-sarvam-key");
  vi.stubEnv("SARVAM_STT_MODEL", "");
  logs = [];
  vi.spyOn(console, "info").mockImplementation((line: string) => void logs.push(line));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("POST /api/voice, Step A", () => {
  it("returns Claude's entries and saves nothing", async () => {
    extractEntries.mockResolvedValue({ entries: [entry()], needs_clarification: false, question: null });
    const res = await POST(stepA());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      transcript: "aloo 300, bikri 1350",
      thread: single("aloo 300, bikri 1350"),
      entries: [entry()],
      needs_clarification: false,
      question: null,
      saved: false,
    });
    expect(extractEntries).toHaveBeenCalledWith(single("aloo 300, bikri 1350"));
    expect(db.tables.entries).toHaveLength(0);
    expect(db.tables.voice_notes).toHaveLength(0);
  });

  it("passes a clarification question through", async () => {
    extractEntries.mockResolvedValue({ entries: [], needs_clarification: true, question: "Aaj kya becha ya khareeda?" });
    const body = await (await POST(stepA({ text: "hello" }))).json();
    expect(body).toMatchObject({ needs_clarification: true, question: "Aaj kya becha ya khareeda?" });
  });

  it.each([
    ["wrong channel", { channel: "sms" }, 400],
    ["the whatsapp channel (not enabled)", { channel: "whatsapp" }, 403],
    ["wrong vendor", { vendor_id: "00000000-0000-0000-0000-000000000002" }, 403],
    ["missing text", { text: "  " }, 400],
    ["text over 1,000 characters", { text: "a".repeat(1001) }, 400],
    ["confirm not true/false", { confirm: "yes" }, 400],
  ])("rejects %s", async (_, over, status) => {
    const res = await POST(stepA(over));
    expect(res.status).toBe(status);
    expect((await res.json()).error).toBeTypeOf("string");
    expect(extractEntries).not.toHaveBeenCalled();
  });

  it("rejects a body that isn't multipart form data", async () => {
    const res = await POST(new Request("http://test/api/voice", { method: "POST", body: "{}", headers: { "content-type": "application/json" } }));
    expect(res.status).toBe(415);
  });

  it("returns 502 when Claude fails", async () => {
    extractEntries.mockRejectedValue(new ExtractionError("Claude's answer was cut off."));
    let res = await POST(stepA());
    expect(res.status).toBe(502);
    expect((await res.json()).error).toBe("Claude's answer was cut off.");

    extractEntries.mockRejectedValue(new Anthropic.APIError(529, undefined, "overloaded", new Headers()));
    res = await POST(stepA());
    expect(res.status).toBe(502);
    expect((await res.json()).error).toBe("Could not reach Claude. Please try again.");
  });
});

describe("POST /api/voice, Step A answering a question (thread)", () => {
  const context = (over: Record<string, unknown> = {}) =>
    JSON.stringify({ message: "aloo 300, tel 100", clarifications: [], question: "Bikri kitni hui?", ...over });

  it("sends the original message and the question and answer, not one joined text", async () => {
    extractEntries.mockResolvedValue({ entries: [entry(), entry({ item: "tel", amount: 100 }), entry({ type: "sale", item: null, amount: 1500 })], needs_clarification: false, question: null });
    const res = await POST(stepA({ text: "1500", thread: context() }));
    expect(res.status).toBe(200);
    const thread = { message: "aloo 300, tel 100", clarifications: [{ question: "Bikri kitni hui?", answer: "1500" }] };
    expect(extractEntries).toHaveBeenCalledWith(thread);
    const body = await res.json();
    expect(body.thread).toEqual(thread);
    expect(body.transcript).toBe("aloo 300, tel 100\nSawaal: Bikri kitni hui?\nJawab: 1500");
    expect(body.entries).toHaveLength(3);
  });

  it("keeps earlier questions and answers in order", async () => {
    extractEntries.mockResolvedValue({ entries: [entry()], needs_clarification: false, question: null });
    await POST(stepA({ text: "nahi, 2900", thread: context({ message: "bikri 2000", clarifications: [{ question: "a?", answer: "b" }], question: "Bikri 2000 hi thi?" }) }));
    expect(extractEntries).toHaveBeenCalledWith({
      message: "bikri 2000",
      clarifications: [{ question: "a?", answer: "b" }, { question: "Bikri 2000 hi thi?", answer: "nahi, 2900" }],
    });
  });

  it.each([
    ["thread that isn't JSON", "{oops"],
    ["thread with no question", JSON.stringify({ message: "aloo 300", clarifications: [] })],
    ["thread with an empty message", JSON.stringify({ message: "", clarifications: [], question: "q?" })],
    ["thread with extra fields", JSON.stringify({ message: "aloo 300", clarifications: [], question: "q?", entries: [] })],
    ["thread with a question over 200 characters", JSON.stringify({ message: "aloo 300", clarifications: [], question: "q".repeat(201) })],
  ])("rejects a %s", async (_, thread) => {
    const res = await POST(stepA({ text: "1500", thread }));
    expect(res.status).toBe(400);
    expect(extractEntries).not.toHaveBeenCalled();
  });

  it("logs only how many questions were asked, never the text", async () => {
    extractEntries.mockResolvedValue({ entries: [entry()], needs_clarification: false, question: null });
    await POST(stepA({ text: "1500", thread: context() }));
    expect(logs[0]).not.toContain("aloo");
    expect(logs[0]).not.toContain("Bikri");
    expect(JSON.parse(logs[0])).toMatchObject({ event: "ok", clarifications: 1 });
  });
});

describe("POST /api/voice, Step A with a voice note", () => {
  it.each([
    ["WebM from Chrome and Android", webmNote(), "audio/webm"],
    ["Ogg/Opus from WhatsApp", blob(oggOpus(12), "audio/ogg; codecs=opus"), "audio/ogg"],
    ["MP4/M4A from Safari", blob(mp4(12, { fragmented: true }), "audio/mp4"), "audio/mp4"],
  ])("transcribes %s with Sarvam and reads the transcript with Claude", async (_, audio, sentType) => {
    sarvamSays(`  ${HEARD} `);
    extractEntries.mockResolvedValue({ entries: [entry({ amount: 280 })], needs_clarification: false, question: null });

    const res = await POST(voice(audio));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      transcript: HEARD,
      thread: single(HEARD),
      heard: HEARD,
      entries: [entry({ amount: 280 })],
      needs_clarification: false,
      question: null,
      saved: false,
    });

    expect(sarvam).toHaveBeenCalledTimes(1);
    const sent = sentToSarvam();
    expect(sent.url).toBe(SARVAM_STT_URL);
    expect(sent.headers.get("api-subscription-key")).toBe("test-sarvam-key");
    expect(sent.form.get("model")).toBe("saaras:v3");
    expect(sent.form.get("mode")).toBe("codemix");
    expect(sent.form.get("language_code")).toBe("unknown");
    expect((sent.form.get("file") as Blob).type).toBe(sentType);
    expect((sent.form.get("file") as Blob).size).toBe(audio.size);

    expect(extractEntries).toHaveBeenCalledWith(single(HEARD));
    // Nothing is saved, and the audio is never stored anywhere.
    expect(db.tables.voice_notes).toHaveLength(0);
    expect(db.tables.entries).toHaveLength(0);
  });

  it("never logs what was said", async () => {
    sarvamSays(HEARD);
    extractEntries.mockResolvedValue({ entries: [entry()], needs_clarification: false, question: null });
    await POST(voice(webmNote()));
    expect(logs).toHaveLength(1);
    expect(logs[0]).not.toContain("aloo");
    expect(JSON.parse(logs[0])).toMatchObject({ event: "ok", input: "audio", audio_format: "webm", transcript_length: HEARD.length });
  });

  it("adds a spoken answer to the thread as the newest answer", async () => {
    sarvamSays("Gupta ji ko");
    extractEntries.mockResolvedValue({ entries: [], needs_clarification: false, question: null });
    const thread = JSON.stringify({ message: "150 ka udhaar diya", clarifications: [], question: "Kisko udhaar diya?" });
    const body = await (await POST(voice(webmNote(), { thread }))).json();
    const expected = { message: "150 ka udhaar diya", clarifications: [{ question: "Kisko udhaar diya?", answer: "Gupta ji ko" }] };
    expect(extractEntries).toHaveBeenCalledWith(expected);
    expect(body).toMatchObject({
      transcript: "150 ka udhaar diya\nSawaal: Kisko udhaar diya?\nJawab: Gupta ji ko",
      thread: expected,
      heard: "Gupta ji ko",
    });
  });

  it.each(["saaras:v4", "saarika:v2.5"])("uses SARVAM_STT_MODEL (%s), and sends a mode only to saaras:v3", async (model) => {
    vi.stubEnv("SARVAM_STT_MODEL", model);
    sarvamSays(HEARD);
    extractEntries.mockResolvedValue({ entries: [], needs_clarification: false, question: null });
    await POST(voice(webmNote()));
    expect(sentToSarvam().form.get("model")).toBe(model);
    expect(sentToSarvam().form.has("mode")).toBe(false);
  });

  it("trims a key pasted with a line break or spaces", async () => {
    vi.stubEnv("SARVAM_API_KEY", "  test-sarvam-key\n");
    sarvamSays(HEARD);
    extractEntries.mockResolvedValue({ entries: [], needs_clarification: false, question: null });
    expect((await POST(voice(webmNote()))).status).toBe(200);
    expect(sentToSarvam().headers.get("api-subscription-key")).toBe("test-sarvam-key");
  });

  it("refuses a key a header can't carry, without calling Sarvam or logging the key", async () => {
    vi.stubEnv("SARVAM_API_KEY", "sk_secret\u2026value");
    const res = await POST(voice(webmNote()));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: NOT_HEARD, code: "not_heard" });
    expect(sarvam).not.toHaveBeenCalled();
    expect(logs.join("\n")).not.toContain("sk_secret");
    expect(JSON.parse(logs[0]).reason).toMatch(/SARVAM_API_KEY has characters/);
  });

  it("logs why fetch threw: name, message and cause, without the key", async () => {
    const cause = Object.assign(new Error("getaddrinfo ENOTFOUND api.sarvam.ai"), { code: "ENOTFOUND", syscall: "getaddrinfo", hostname: "api.sarvam.ai" });
    sarvam.mockRejectedValue(new TypeError("fetch failed", { cause }));
    const res = await POST(voice(webmNote()));
    expect(res.status).toBe(502);
    const line = JSON.parse(logs[0]);
    expect(line).toMatchObject({
      event: "stt_failed",
      reason: "sarvam request failed",
      error: {
        name: "TypeError",
        message: "fetch failed",
        cause: { name: "Error", message: "getaddrinfo ENOTFOUND api.sarvam.ai", code: "ENOTFOUND", syscall: "getaddrinfo", hostname: "api.sarvam.ai" },
      },
    });
    expect(logs[0]).not.toContain("test-sarvam-key");
  });

  it("logs Sarvam's own error code and message when it refuses", async () => {
    sarvam.mockResolvedValue(
      Response.json({ error: { message: "Invalid model: saaras:v9", code: "invalid_request_error", request_id: "req_9" } }, { status: 400 }),
    );
    const res = await POST(voice(webmNote()));
    expect(res.status).toBe(502);
    expect(JSON.parse(logs[0])).toMatchObject({
      event: "stt_failed",
      reason: "sarvam returned 400",
      error: { status: 400, code: "invalid_request_error", message: "Invalid model: saaras:v9", request_id: "req_9" },
    });
  });

  it("asks the vendor to repeat when Sarvam hears nothing", async () => {
    sarvamSays("   ");
    const res = await POST(voice(webmNote()));
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: NOT_HEARD, code: "not_heard" });
    expect(NOT_HEARD).toBe("Awaaz saaf nahi aayi, dobara boliye ya likh dijiye.");
    expect(extractEntries).not.toHaveBeenCalled();
  });

  it.each([
    ["Sarvam returns an error", () => sarvam.mockResolvedValue(Response.json({ error: { message: "bad" } }, { status: 500 }))],
    ["Sarvam can't be reached", () => sarvam.mockRejectedValue(new TypeError("fetch failed"))],
    ["Sarvam's answer has no transcript", () => sarvam.mockResolvedValue(Response.json({ request_id: "x" }))],
    ["SARVAM_API_KEY is not set", () => vi.stubEnv("SARVAM_API_KEY", "")],
  ])("asks the vendor to repeat when %s", async (_, setUp) => {
    setUp();
    const res = await POST(voice(webmNote()));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: NOT_HEARD, code: "not_heard" });
    expect(extractEntries).not.toHaveBeenCalled();
  });

  it("sends a real multipart request that a server can read (real fetch, local fake Sarvam)", async () => {
    let received: { method?: string; headers: IncomingMessage["headers"]; form: FormData } | null = null;
    const server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      // Parse the body the way any multipart server would.
      const form = await new Request("http://fake-sarvam/", {
        method: "POST",
        headers: { "content-type": String(req.headers["content-type"]) },
        body: Buffer.concat(chunks),
      }).formData();
      received = { method: req.method, headers: req.headers, form };
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ request_id: "r1", transcript: HEARD, language_code: "hi-IN" }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const local = `http://127.0.0.1:${(server.address() as AddressInfo).port}/speech-to-text`;
    const urls: string[] = [];
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      urls.push(String(url));
      return realFetch(local, init); // same init as for Sarvam; only the host changes
    });
    extractEntries.mockResolvedValue({ entries: [entry()], needs_clarification: false, question: null });

    try {
      const note = webm(14.5);
      const res = await POST(voice(blob(note, "audio/webm;codecs=opus")));
      expect(logs.join("\n")).not.toContain("stt_failed");
      expect(res.status).toBe(200);
      expect((await res.json()).transcript).toBe(HEARD);

      expect(urls).toEqual(["https://api.sarvam.ai/speech-to-text"]);
      const got = received!;
      expect(got.method).toBe("POST");
      expect(got.headers["content-type"]).toMatch(/^multipart\/form-data; boundary=/);
      expect(got.headers["api-subscription-key"]).toBe("test-sarvam-key");
      const file = got.form.get("file") as File;
      expect(file).toBeInstanceOf(File);
      expect(file.name).toBe("voice-note.webm");
      expect(file.type).toBe("audio/webm");
      expect(new Uint8Array(await file.arrayBuffer())).toEqual(note);
      expect(got.form.get("model")).toBe("saaras:v3");
      expect(got.form.get("mode")).toBe("codemix");
      expect(got.form.get("language_code")).toBe("unknown");
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("refuses a note over 2 MB without calling Sarvam", async () => {
    const big = new Uint8Array(2 * 1024 * 1024 + 1);
    big.set(webm(8));
    const res = await POST(voice(blob(big, "audio/webm")));
    expect(res.status).toBe(413);
    expect((await res.json()).code).toBe("audio_too_large");
    expect(sarvam).not.toHaveBeenCalled();
  });

  it("refuses a note over 30 seconds without calling Sarvam", async () => {
    const res = await POST(voice(blob(oggOpus(45), "audio/ogg")));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "Voice note is too long (max 30 seconds)", code: "audio_too_long" });
    expect(sarvam).not.toHaveBeenCalled();
  });

  it("lets a recorder's few extra milliseconds through", async () => {
    sarvamSays(HEARD);
    extractEntries.mockResolvedValue({ entries: [], needs_clarification: false, question: null });
    expect((await POST(voice(blob(oggOpus(30.3), "audio/ogg")))).status).toBe(200);
  });

  it.each([
    ["WAV", blob(wav(), "audio/wav")],
    ["a text file called .webm", blob(new TextEncoder().encode("aloo 300, bikri 1350 ..."), "audio/webm")],
  ])("refuses %s without calling Sarvam", async (_, audio) => {
    const res = await POST(voice(audio));
    expect(res.status).toBe(415);
    expect(await res.json()).toMatchObject({ error: "Unsupported audio format. Send WebM, Ogg/Opus or MP4/M4A.", code: "audio_format" });
    expect(sarvam).not.toHaveBeenCalled();
  });

  it.each([
    ["audio and text together", voice(webmNote(), { text: "aloo 300" })],
    ["audio sent as text", voice("aloo 300")],
    ["an empty file", voice(blob(new Uint8Array(0), "audio/webm"))],
  ])("rejects %s", async (_, request) => {
    const res = await POST(request);
    expect(res.status).toBe(400);
    expect(sarvam).not.toHaveBeenCalled();
  });
});

describe("POST /api/voice, Step B", () => {
  it("saves the entries, never calls Claude, and replies from the database totals", async () => {
    const today = todayInIndia();
    db.tables.daily_totals = [{ vendor_id: DEMO, entry_date: today, sales: 1350, costs: 300, profit: 1050 }];
    const entries = [entry(), entry({ type: "sale", item: null, amount: 1350 })];
    const res = await POST(stepB(entries));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(extractEntries).not.toHaveBeenCalled();
    expect(body.saved).toBe(true);
    expect(body.summary).toMatchObject({ sales: 1350, costs: 300, profit: 1050, vs_yesterday: null });
    expect(body.reply_hi).toBe("Aaj ki bikri ₹1,350, kharcha ₹300, munafa ₹1,050. Sabse bada kharcha: Aloo ₹300.");
    expect(db.tables.voice_notes).toEqual([expect.objectContaining({ vendor_id: DEMO, channel: "web_demo", status: "confirmed" })]);
    expect(db.tables.entries).toHaveLength(2);
    expect(db.tables.entries[0]).toMatchObject({ vendor_id: DEMO, entry_date: today, source: "typed", voice_note_id: db.tables.voice_notes[0].id });
  });

  it("saves a voice note's entries as source = voice, with no audio stored", async () => {
    const res = await POST(stepB([entry(), entry({ type: "sale", item: null, amount: 1350 })], { source: "voice" }));
    expect(res.status).toBe(200);
    expect(db.tables.entries.map((e) => e.source)).toEqual(["voice", "voice"]);
    expect(db.tables.voice_notes[0].audio_url ?? null).toBeNull();
  });

  it("saves typed entries as source = typed", async () => {
    await POST(stepB([entry()], { source: "typed" }));
    expect(db.tables.entries[0].source).toBe("typed");
  });

  it("accepts a whole thread as the transcript, up to 3,000 characters", async () => {
    const long = "aloo 300\nSawaal: Bikri kitni hui?\nJawab: " + "1".repeat(3000 - 41);
    expect(long).toHaveLength(3000);
    const ok = await POST(stepB([entry()], { transcript: long }));
    expect(await ok.clone().json()).toMatchObject({ saved: true });
    expect(ok.status).toBe(200);
    // Saved with \n line breaks, though multipart sends them as \r\n.
    expect(db.tables.voice_notes[0].transcript).toBe(long);
    const res = await POST(stepB([entry()], { transcript: long + "1" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("transcript is too long (max 3,000 characters)");
  });

  it("rejects any other source", async () => {
    const res = await POST(stepB([entry()], { source: "corrected" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("source must be voice or typed");
    expect(db.tables.entries).toHaveLength(0);
  });

  it("lists every invalid entry by index and saves nothing", async () => {
    const res = await POST(stepB([entry(), entry({ amount: -5 }), entry({ type: "udhaar_given", counterparty: null })]));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.details.map((d: { index: number }) => d.index)).toEqual([1, 2]);
    expect(db.tables.entries).toHaveLength(0);
  });

  it.each([
    ["entries that aren't JSON", "not json"],
    ["entries that aren't a list", "{}"],
    ["an empty list", "[]"],
  ])("rejects %s", async (_, raw) => {
    const res = await POST(req({ vendor_id: DEMO, channel: "web_demo", confirm: "true", transcript: "x", entries: raw }));
    expect(res.status).toBe(400);
  });

  it("rejects the wrong vendor", async () => {
    const res = await POST(stepB([entry()], { vendor_id: "00000000-0000-0000-0000-000000000002" }));
    expect(res.status).toBe(403);
    expect(db.tables.voice_notes).toHaveLength(0);
  });

  it("removes the voice note when the entries insert fails", async () => {
    db.failNext.entries = "23514";
    const res = await POST(stepB([entry()]));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("Could not save to the database. Nothing was saved.");
    expect(db.tables.voice_notes).toHaveLength(0);
  });
});
