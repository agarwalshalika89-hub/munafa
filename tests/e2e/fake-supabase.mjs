// Fake of the Supabase REST API (PostgREST) for the Playwright smoke tests.
// Only the calls the app makes are supported. Data lives in memory; the
// reset_demo RPC (POST /api/demo/reset) puts the seed data back.
//
// Run: node tests/e2e/fake-supabase.mjs [port]   (default 54329)
import http from "node:http";
import { randomUUID } from "node:crypto";

const PORT = Number(process.argv[2] ?? 54329);
const VENDOR = "00000000-0000-0000-0000-000000000001";
const COSTS = ["stock_purchase", "running_cost", "wastage"];

const istDate = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
const daysAgo = (n) => istDate(new Date(Date.now() - n * 86_400_000));

let entries = [];

/** A week of history, no entries today, one loss day (−₹1,080) and some udhaar. */
function seed() {
  entries = [];
  const add = (n, type, item, amount, counterparty = null) =>
    entries.push({
      id: randomUUID(), vendor_id: VENDOR, entry_date: daysAgo(n), type, item, quantity: null, unit: null,
      amount, counterparty, paid_by: null, source: "typed", created_at: new Date(Date.now() - n * 86_400_000).toISOString(),
    });
  [1080, 920, -1080, 1240, 760, 1310].forEach((profit, i) => {
    const n = 6 - i;
    add(n, "sale", null, profit > 0 ? profit + 500 : 200);
    add(n, "stock_purchase", "aloo", profit > 0 ? 500 : 1280);
  });
  add(3, "udhaar_given", null, 200, "Verma ji");
}
seed();

function dailyTotals() {
  const byDay = new Map();
  for (const e of entries) {
    const t = byDay.get(e.entry_date) ?? { vendor_id: VENDOR, entry_date: e.entry_date, sales: 0, costs: 0, profit: 0 };
    if (e.type === "sale") t.sales += e.amount;
    if (COSTS.includes(e.type)) t.costs += e.amount;
    t.profit = t.sales - t.costs;
    byDay.set(e.entry_date, t);
  }
  return [...byDay.values()];
}

function udhaarBalances() {
  const sign = { udhaar_given: 1, udhaar_collected: -1 };
  const byName = new Map();
  for (const e of entries) {
    if (!e.counterparty || !(e.type in sign)) continue;
    byName.set(e.counterparty, (byName.get(e.counterparty) ?? 0) + sign[e.type] * e.amount);
  }
  return [...byName].map(([counterparty, owed_to_vendor]) => ({ vendor_id: VENDOR, counterparty, owed_to_vendor }));
}

const tables = () => ({
  vendors: [{ id: VENDOR, name: "Raju Chaat Corner", goal_text: "School fees", goal_amount: 15000 }],
  daily_totals: dailyTotals(),
  entries,
  udhaar_balances: udhaarBalances(),
  tips: [],
});

/** Apply PostgREST filters (eq, gte, lte, in), order and limit from the query string. */
function query(rows, params) {
  for (const [col, value] of params) {
    if (["select", "order", "limit", "offset"].includes(col)) continue;
    const [op, ...rest] = value.split(".");
    const arg = rest.join(".");
    rows = rows.filter((r) => {
      const v = String(r[col]);
      if (op === "eq") return v === arg;
      if (op === "gte") return v >= arg;
      if (op === "lte") return v <= arg;
      if (op === "in") return arg.replace(/[()"]/g, "").split(",").includes(v);
      return true;
    });
  }
  const order = params.getAll("order").join(",");
  if (order) {
    rows = [...rows].sort((a, b) => {
      for (const part of order.split(",")) {
        const [col, dir] = part.split(".");
        if (a[col] !== b[col]) return (a[col] < b[col] ? -1 : 1) * (dir === "desc" ? -1 : 1);
      }
      return 0;
    });
  }
  const limit = params.get("limit");
  return limit ? rows.slice(0, Number(limit)) : rows;
}

http
  .createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const url = new URL(req.url, "http://fake");
    const path = url.pathname.replace(/^\/rest\/v1\//, "");
    const one = (req.headers.accept ?? "").includes("application/vnd.pgrst.object");
    const send = (data) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(one ? (Array.isArray(data) ? (data[0] ?? null) : data) : data));
    };

    if (path === "rpc/reset_demo") {
      seed();
      return send(null);
    }
    if (req.method === "POST") {
      const rows = [JSON.parse(body)].flat();
      if (path === "voice_notes") return send(rows.map(() => ({ id: randomUUID() })));
      if (path === "entries") {
        for (const r of rows) entries.push({ ...r, id: randomUUID(), created_at: new Date().toISOString() });
        return send([]);
      }
    }
    if (req.method === "PATCH" && path === "entries") {
      const changes = JSON.parse(body);
      const hit = query(entries, url.searchParams);
      hit.forEach((e) => Object.assign(e, changes));
      return send(hit);
    }
    if (req.method === "DELETE" && path === "entries") {
      const hit = query(entries, url.searchParams);
      entries = entries.filter((e) => !hit.includes(e));
      return send(hit);
    }
    send(query(tables()[path] ?? [], url.searchParams));
  })
  .listen(PORT, "127.0.0.1", () => console.log(`fake supabase on http://127.0.0.1:${PORT}`));
