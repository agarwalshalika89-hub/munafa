import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const extractEntries = vi.fn();
vi.mock("@/lib/extract", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/extract")>()),
  extractEntries: (thread: unknown) => extractEntries(thread),
}));
// The eval must never touch the database.
vi.mock("@/lib/supabase-admin", () => ({
  supabaseAdmin: () => {
    throw new Error("database used");
  },
}));

const { POST } = await import("@/app/api/eval/route");

const call = (body: unknown) =>
  POST(new Request("http://test/api/eval", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));

beforeEach(() => {
  vi.stubEnv("EVAL_PASSWORD", "secret");
  extractEntries.mockReset();
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => vi.unstubAllEnvs());

describe("POST /api/eval", () => {
  it("is off when EVAL_PASSWORD is not set", async () => {
    vi.stubEnv("EVAL_PASSWORD", "");
    expect((await call({ password: "", caseId: 1 })).status).toBe(503);
  });

  it("rejects a wrong password without calling Claude", async () => {
    expect((await call({ password: "guess", caseId: 1 })).status).toBe(401);
    expect(extractEntries).not.toHaveBeenCalled();
  });

  it("checks the password alone", async () => {
    expect(await (await call({ password: "secret" })).json()).toEqual({ ok: true });
  });

  it("runs one case by id and compares the result", async () => {
    extractEntries.mockResolvedValue({
      entries: [
        { type: "stock_purchase", item: "aloo", quantity: null, unit: null, amount: 300, counterparty: null, paid_by: null },
        { type: "stock_purchase", item: "tel", quantity: null, unit: null, amount: 120, counterparty: null, paid_by: null },
        { type: "sale", item: null, quantity: null, unit: null, amount: 1350, counterparty: null, paid_by: null },
      ],
      needs_clarification: false,
      question: null,
    });
    const body = await (await call({ password: "secret", caseId: 1 })).json();
    expect(extractEntries).toHaveBeenCalledWith({ message: "aloo 300, tel 120, bikri 1350", clarifications: [] });
    expect(body).toMatchObject({ id: 1, pass: true, differences: [] });
  });

  it("runs a thread case with its questions and answers", async () => {
    extractEntries.mockResolvedValue({
      entries: [{ type: "sale", item: null, quantity: null, unit: null, amount: 2900, counterparty: null, paid_by: null }],
      needs_clarification: false,
      question: null,
    });
    const body = await (await call({ password: "secret", caseId: 24 })).json();
    expect(extractEntries).toHaveBeenCalledWith({
      message: "bikri 2000",
      clarifications: [{ question: "Bikri 2000 hi thi?", answer: "nahi, 2900" }],
    });
    expect(body).toMatchObject({ id: 24, pass: true });
  });

  it("reports what differed", async () => {
    extractEntries.mockResolvedValue({ entries: [], needs_clarification: true, question: "?" });
    const body = await (await call({ password: "secret", caseId: 12 })).json();
    expect(body.pass).toBe(false);
    expect(body.differences).toEqual(["needs_clarification expected false, got true", "missing: sale 1350"]);
  });

  it("accepts only a case id, never free text", async () => {
    expect((await call({ password: "secret", caseId: 99 })).status).toBe(404);
    expect((await call({ password: "secret", text: "anything" })).status).toBe(400);
    expect(extractEntries).not.toHaveBeenCalled();
  });

  it("returns 502 when Claude fails", async () => {
    extractEntries.mockRejectedValue(new Error("boom"));
    expect((await call({ password: "secret", caseId: 1 })).status).toBe(502);
  });
});
