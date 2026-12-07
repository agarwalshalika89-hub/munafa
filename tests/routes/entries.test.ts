import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeDb, type FakeDb } from "../helpers/fake-supabase-client";

let db: FakeDb;
vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: () => db.client }));

const { PATCH, DELETE } = await import("@/app/api/entries/[id]/route");

const DEMO = "00000000-0000-0000-0000-000000000001";
const MINE = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

const ctx = (id: string) => ({ params: Promise.resolve({ id }) }) as Parameters<typeof PATCH>[1];
const patch = (id: string, body: unknown, contentType = "application/json") =>
  PATCH(new Request(`http://test/api/entries/${id}`, { method: "PATCH", body: typeof body === "string" ? body : JSON.stringify(body), headers: { "content-type": contentType } }), ctx(id));
const del = (id: string) => DELETE(new Request(`http://test/api/entries/${id}`, { method: "DELETE" }), ctx(id));

beforeEach(() => {
  db = createFakeDb({
    entries: [
      { id: MINE, vendor_id: DEMO, entry_date: "2026-12-07", type: "stock_purchase", item: "aloo", quantity: null, unit: null, amount: 300, counterparty: null, source: "typed" },
      { id: OTHER, vendor_id: "00000000-0000-0000-0000-000000000002", entry_date: "2026-12-07", type: "sale", item: null, quantity: null, unit: null, amount: 900, counterparty: null, source: "typed" },
    ],
  });
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("PATCH /api/entries/[id]", () => {
  it("changes the amount and item and marks the entry corrected", async () => {
    const res = await patch(MINE, { amount: 280, item: "  tel " });
    expect(res.status).toBe(200);
    expect((await res.json()).entry).toMatchObject({ id: MINE, amount: 280, item: "tel", source: "corrected" });
  });

  it("clears the item with an empty value", async () => {
    await patch(MINE, { item: "" });
    expect(db.tables.entries[0].item).toBeNull();
  });

  it.each([
    ["a negative amount", { amount: -1 }],
    ["an amount as text", { amount: "300" }],
    ["nothing to change", {}],
    ["an unknown field", { amount: 10, vendor_id: DEMO }],
    ["an item over 100 characters", { item: "a".repeat(101) }],
  ])("rejects %s", async (_, body) => {
    expect((await patch(MINE, body)).status).toBe(400);
    expect(db.tables.entries[0].amount).toBe(300);
  });

  it("rejects bad JSON and the wrong content type", async () => {
    expect((await patch(MINE, "{bad")).status).toBe(400);
    expect((await patch(MINE, { amount: 1 }, "text/plain")).status).toBe(415);
  });

  it("rejects an id that isn't a UUID", async () => {
    expect((await patch("abc", { amount: 1 })).status).toBe(400);
  });

  it("returns 404 for another vendor's entry or a missing one", async () => {
    expect((await patch(OTHER, { amount: 1 })).status).toBe(404);
    expect(db.tables.entries[1].amount).toBe(900);
    expect((await patch("33333333-3333-4333-8333-333333333333", { amount: 1 })).status).toBe(404);
  });

  it("returns 500 when the database fails", async () => {
    db.failNext.entries = "XX000";
    expect((await patch(MINE, { amount: 1 })).status).toBe(500);
  });
});

describe("DELETE /api/entries/[id]", () => {
  it("deletes the demo vendor's entry", async () => {
    const res = await del(MINE);
    expect(await res.json()).toEqual({ deleted: true });
    expect(db.tables.entries.map((e) => e.id)).toEqual([OTHER]);
  });

  it("won't delete another vendor's entry", async () => {
    expect((await del(OTHER)).status).toBe(404);
    expect(db.tables.entries).toHaveLength(2);
  });
});
