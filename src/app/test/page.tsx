"use client";

import { useState } from "react";

const DEMO_VENDOR_ID = "00000000-0000-0000-0000-000000000001";

type Result = Record<string, unknown> & { transcript?: string; entries?: unknown[] };

export default function TestPage() {
  const [text, setText] = useState("aloo 300, tel 120, bikri 1350, Sharma ji ka 200 udhaar");
  const [entriesJson, setEntriesJson] = useState("");
  const [transcript, setTranscript] = useState("");
  const [result, setResult] = useState<string>("");
  const [busy, setBusy] = useState(false);

  async function post(fields: Record<string, string>) {
    const form = new FormData();
    form.set("vendor_id", DEMO_VENDOR_ID);
    form.set("channel", "web_demo");
    for (const [k, v] of Object.entries(fields)) form.set(k, v);

    setBusy(true);
    try {
      const res = await fetch("/api/voice", { method: "POST", body: form });
      const data: Result = await res.json();
      setResult(`HTTP ${res.status}\n${JSON.stringify(data, null, 2)}`);
      return res.ok ? data : null;
    } catch (e) {
      setResult(`Request failed: ${String(e)}`);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    const data = await post({ text });
    if (data?.entries) {
      setTranscript(data.transcript ?? text);
      setEntriesJson(JSON.stringify(data.entries, null, 2));
    }
  }

  async function confirm() {
    await post({ confirm: "true", transcript, entries: entriesJson });
  }

  return (
    <main className="p-4">
      <h1>Munafa /api/voice test</h1>

      <p>Message ({text.length}/1000)</p>
      <textarea className="border" rows={4} cols={70} value={text} onChange={(e) => setText(e.target.value)} />
      <br />
      <button className="border px-2" onClick={send} disabled={busy}>
        Send
      </button>

      <p>Entries to confirm (editable JSON)</p>
      <textarea className="border" rows={14} cols={70} value={entriesJson} onChange={(e) => setEntriesJson(e.target.value)} />
      <br />
      <button className="border px-2" onClick={confirm} disabled={busy || !entriesJson}>
        Confirm
      </button>

      <p>Result</p>
      <pre>{busy ? "Working..." : result}</pre>
    </main>
  );
}
