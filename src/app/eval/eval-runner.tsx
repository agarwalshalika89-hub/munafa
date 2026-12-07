"use client";

import { useState } from "react";

const CONCURRENCY = 3;

type CaseInfo = {
  id: number;
  message: string;
  clarifications: { question: string; answer: string }[];
  note: string | null;
};

type Row =
  | { state: "waiting" }
  | { state: "running" }
  | { state: "done"; pass: boolean; differences: string[]; ms: number }
  | { state: "error"; error: string };

async function call(password: string, caseId?: number) {
  const res = await fetch("/api/eval", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(caseId === undefined ? { password } : { password, caseId }),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, data };
}

export function EvalRunner({ cases }: { cases: CaseInfo[] }) {
  const [password, setPassword] = useState("");
  const [rows, setRows] = useState<Record<number, Row>>({});
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState<number | null>(null);

  const setRow = (id: number, row: Row) => setRows((r) => ({ ...r, [id]: row }));

  async function run() {
    if (running || !password) return;
    setMessage(null);
    setElapsed(null);
    setRunning(true);
    try {
      // Check the password before spending anything.
      const check = await call(password);
      if (!check.ok) {
        setMessage(String(check.data.error ?? `HTTP ${check.status}`));
        return;
      }

      setRows(Object.fromEntries(cases.map((c) => [c.id, { state: "waiting" } as Row])));
      const started = Date.now();
      const queue = [...cases];
      async function worker() {
        for (let c = queue.shift(); c; c = queue.shift()) {
          setRow(c.id, { state: "running" });
          try {
            const { ok, status, data } = await call(password, c.id);
            if (ok) {
              setRow(c.id, {
                state: "done",
                pass: data.pass === true,
                differences: (data.differences as string[]) ?? [],
                ms: Number(data.ms ?? 0),
              });
            } else {
              setRow(c.id, { state: "error", error: String(data.error ?? `HTTP ${status}`) });
            }
          } catch {
            setRow(c.id, { state: "error", error: "Request failed" });
          }
        }
      }
      await Promise.all(Array.from({ length: CONCURRENCY }, worker));
      setElapsed(Date.now() - started);
    } finally {
      setRunning(false);
    }
  }

  const results = Object.values(rows);
  const finished = results.filter((r) => r.state === "done" || r.state === "error").length;
  const passed = results.filter((r) => r.state === "done" && r.pass).length;

  return (
    <main className="mx-auto w-full max-w-5xl p-4 text-neutral-900">
      <h1 className="text-2xl font-bold">Munafa AI accuracy eval</h1>
      <p className="mt-1 text-sm text-neutral-600">
        Runs only Step A (reading the message) for each case, {CONCURRENCY} at a time. Nothing is saved.
      </p>

      <form
        className="mt-4 flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password"
          aria-label="Password"
          autoComplete="current-password"
          className="h-11 rounded-lg border border-neutral-300 px-3"
        />
        <button
          type="submit"
          disabled={running || !password}
          className="h-11 rounded-lg bg-neutral-900 px-5 font-semibold text-white disabled:opacity-50"
        >
          {running ? "Running…" : "Run"}
        </button>
        {message && (
          <span className="font-semibold text-red-600" role="alert">
            {message}
          </span>
        )}
      </form>

      {results.length > 0 && (
        <p className="mt-4 text-xl font-bold" aria-live="polite">
          {passed}/{cases.length} passed
          <span className="ml-3 text-base font-normal text-neutral-600">
            {elapsed !== null ? `in ${(elapsed / 1000).toFixed(1)}s` : `${finished}/${cases.length} done…`}
          </span>
        </p>
      )}

      <table className="mt-4 w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-neutral-300">
            <th className="w-10 py-2 pr-2">#</th>
            <th className="py-2 pr-2">Message</th>
            <th className="w-20 py-2 pr-2">Result</th>
            <th className="py-2">What differed</th>
          </tr>
        </thead>
        <tbody>
          {cases.map((c) => {
            const row = rows[c.id];
            return (
              <tr key={c.id} className="border-b border-neutral-100 align-top">
                <td className="py-2 pr-2 text-neutral-500">{c.id}</td>
                <td className="py-2 pr-2">
                  {c.message}
                  {c.clarifications.map((q, i) => (
                    <span key={i} className="mt-0.5 block border-l-2 border-neutral-300 pl-2 text-neutral-700">
                      <span className="text-neutral-500">Q:</span> {q.question} <span className="text-neutral-500">A:</span> {q.answer}
                    </span>
                  ))}
                  {c.note && <span className="block text-xs text-neutral-500">{c.note}</span>}
                </td>
                <td className="py-2 pr-2 font-semibold">
                  {!row || row.state === "waiting" ? (
                    <span className="text-neutral-400">—</span>
                  ) : row.state === "running" ? (
                    <span className="text-neutral-500">…</span>
                  ) : row.state === "error" ? (
                    <span className="text-red-600">❌ error</span>
                  ) : row.pass ? (
                    <span className="text-green-700">✅ pass</span>
                  ) : (
                    <span className="text-red-600">❌ fail</span>
                  )}
                </td>
                <td className="py-2 text-neutral-700">
                  {row?.state === "error" && row.error}
                  {row?.state === "done" && (
                    <ul>
                      {row.differences.map((d) => (
                        <li key={d}>{d}</li>
                      ))}
                    </ul>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </main>
  );
}
