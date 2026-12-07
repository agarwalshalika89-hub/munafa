import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeDb, type FakeDb } from "../helpers/fake-supabase-client";

let db: FakeDb;
vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: () => db.client }));

const { POST } = await import("@/app/api/demo/reset/route");

const reset = (headers: Record<string, string> = {}) => POST(new Request("http://test/api/demo/reset", { method: "POST", headers }));

beforeEach(() => {
  db = createFakeDb();
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("POST /api/demo/reset", () => {
  it("calls reset_demo() with no arguments", async () => {
    const res = await reset({ "sec-fetch-site": "same-origin" });
    expect(await res.json()).toEqual({ reset: true });
    expect(db.rpcCalls).toEqual(["reset_demo"]);
  });

  it("works for clients that don't send Sec-Fetch-Site", async () => {
    expect((await reset()).status).toBe(200);
  });

  it.each(["cross-site", "same-site"])("refuses a %s browser request", async (site) => {
    const res = await reset({ "sec-fetch-site": site });
    expect(res.status).toBe(403);
    expect(db.rpcCalls).toEqual([]);
  });

  it("returns 500 when reset_demo() fails", async () => {
    db.failNext["rpc:reset_demo"] = "P0001";
    const res = await reset();
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("Could not reset the demo.");
  });
});
