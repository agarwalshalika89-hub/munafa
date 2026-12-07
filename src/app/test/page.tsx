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
  const [audio, setAudio] = useState<File | null>(null);
  const [source, setSource] = useState<"typed" | "voice">("typed");

  async function post(fields: Record<string, string | Blob>) {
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

  async function send(fields: Record<string, string | Blob>, as: "typed" | "voice") {
    const data = await post(fields);
    if (data?.entries) {
      setTranscript(data.transcript ?? "");
      setEntriesJson(JSON.stringify(data.entries, null, 2));
      setSource(as);
    }
  }

  async function confirm() {
    await post({ confirm: "true", transcript, entries: entriesJson, source });
  }

  return (
    <main className="p-4">
      <h1>Munafa /api/voice test</h1>

      <p>Message ({text.length}/1000)</p>
      <textarea className="border" rows={4} cols={70} value={text} onChange={(e) => setText(e.target.value)} />
      <br />
      <button className="border px-2" onClick={() => send({ text }, "typed")} disabled={busy}>
        Send
      </button>

      <p>Or a voice note file (WebM, Ogg/Opus or MP4/M4A; at most 30 seconds and 2 MB)</p>
      <input type="file" accept="audio/*,.ogg,.opus,.m4a,.webm" onChange={(e) => setAudio(e.target.files?.[0] ?? null)} />
      <button className="border px-2" onClick={() => audio && send({ audio }, "voice")} disabled={busy || !audio}>
        Send audio
      </button>

      <p>Entries to confirm (editable JSON), saved as source = {source}</p>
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
