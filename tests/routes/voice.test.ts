import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeDb, type FakeDb } from "../helpers/fake-supabase-client";

let db: FakeDb;
vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: () => db.client }));

const extractEntries = vi.fn();
vi.mock("@/lib/extract", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/extract")>()),
  extractEntries: (text: string) => extractEntries(text),
}));

const { POST } = await import("@/app/api/voice/route");
const { ExtractionError } = await import("@/lib/extract");
const Anthropic = (await import("@anthropic-ai/sdk")).default;
const { todayInIndia } = await import("@/lib/ledger");

const DEMO = "00000000-0000-0000-0000-000000000001";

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

beforeEach(() => {
  db = createFakeDb({ daily_totals: [] });
  extractEntries.mockReset();
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("POST /api/voice, Step A", () => {
  it("returns Claude's entries and saves nothing", async () => {
    extractEntries.mockResolvedValue({ entries: [entry()], needs_clarification: false, question: null });
    const res = await POST(stepA());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      transcript: "aloo 300, bikri 1350",
      entries: [entry()],
      needs_clarification: false,
      question: null,
      saved: false,
    });
    expect(extractEntries).toHaveBeenCalledWith("aloo 300, bikri 1350");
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

  it("rejects audio for now", async () => {
    const res = await POST(req({ vendor_id: DEMO, channel: "web_demo", text: "x", audio: new Blob(["x"]) }));
    expect(res.status).toBe(400);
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
