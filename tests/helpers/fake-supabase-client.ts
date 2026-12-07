/**
 * In-memory stand-in for the Supabase client, for route tests. Supports the
 * query-builder calls the app uses (select, insert, update, delete, eq, in,
 * gte, lte, order, limit, single, maybeSingle, rpc) on plain arrays.
 */
type Row = Record<string, unknown>;
type Filter = (r: Row) => boolean;
type DbError = { code: string; message: string };

export type FakeDb = {
  tables: Record<string, Row[]>;
  /** Make the next call on this table (or "rpc:<name>") fail with this code. */
  failNext: Record<string, string>;
  rpcCalls: string[];
  client: unknown;
};

let ids = 0;
const newId = () => `aaaaaaaa-0000-4000-8000-${String(++ids).padStart(12, "0")}`;

export function createFakeDb(tables: Record<string, Row[]> = {}): FakeDb {
  const db: FakeDb = { tables: { entries: [], voice_notes: [], ...tables }, failNext: {}, rpcCalls: [], client: null };

  const takeFailure = (key: string): DbError | null => {
    const code = db.failNext[key];
    if (!code) return null;
    delete db.failNext[key];
    return { code, message: "fake failure" };
  };

  function from(table: string) {
    let op: "select" | "insert" | "update" | "delete" = "select";
    let payload: Row[] = [];
    let changes: Row = {};
    let returning = false;
    let mode: "many" | "single" | "maybe" = "many";
    let limit: number | null = null;
    const filters: Filter[] = [];

    const run = (): { data: unknown; error: DbError | null } => {
      const error = takeFailure(table);
      if (error) return { data: null, error };
      const rows = (db.tables[table] ??= []);
      let out: Row[];
      if (op === "insert") {
        out = payload.map((r) => ({ id: newId(), created_at: new Date().toISOString(), ...r }));
        rows.push(...out);
        if (!returning) return { data: null, error: null };
      } else {
        out = rows.filter((r) => filters.every((f) => f(r)));
        if (op === "update") out.forEach((r) => Object.assign(r, changes));
        if (op === "delete") db.tables[table] = rows.filter((r) => !out.includes(r));
        if (limit !== null) out = out.slice(0, limit);
      }
      if (mode === "single") return out.length === 1 ? { data: out[0], error: null } : { data: null, error: { code: "PGRST116", message: "not one row" } };
      if (mode === "maybe") return { data: out[0] ?? null, error: null };
      return { data: out, error: null };
    };

    const q = {
      select() { if (op !== "select") returning = true; return q; },
      insert(rows: Row | Row[]) { op = "insert"; payload = [rows].flat(); return q; },
      update(c: Row) { op = "update"; changes = c; return q; },
      delete() { op = "delete"; return q; },
      eq(col: string, v: unknown) { filters.push((r) => r[col] === v); return q; },
      in(col: string, vs: unknown[]) { filters.push((r) => vs.includes(r[col])); return q; },
      gte(col: string, v: string) { filters.push((r) => String(r[col]) >= v); return q; },
      lte(col: string, v: string) { filters.push((r) => String(r[col]) <= v); return q; },
      order() { return q; },
      limit(n: number) { limit = n; return q; },
      single() { mode = "single"; return q; },
      maybeSingle() { mode = "maybe"; return q; },
      then<T>(resolve: (v: { data: unknown; error: DbError | null }) => T, reject?: (e: unknown) => T) {
        try { return Promise.resolve(resolve(run())); } catch (e) { return reject ? Promise.resolve(reject(e)) : Promise.reject(e); }
      },
    };
    return q;
  }

  db.client = {
    from,
    async rpc(name: string) {
      db.rpcCalls.push(name);
      const error = takeFailure(`rpc:${name}`);
      return { data: null, error };
    },
  };
  return db;
}
