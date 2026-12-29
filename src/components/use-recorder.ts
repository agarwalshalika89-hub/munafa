"use client";

import { useEffect, useRef, useState } from "react";
import { MAX_AUDIO_SECONDS } from "@/lib/audio";

/** Shorter than this is taken as an accidental tap. */
const MIN_SECONDS = 1;

/** Opus first (small files, read by Sarvam); Safari only records MP4/AAC. */
const PREFERRED_TYPES = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm"];

export type RecorderProblem = "blocked" | "no-mic" | "unsupported" | "failed" | "too-short";

type Active = { recorder: MediaRecorder; stream: MediaStream; started: number; timers: number[]; cancelled: boolean };

/**
 * Tap to start, tap again to stop. Stops on its own at MAX_AUDIO_SECONDS.
 * The recording stays in the browser until `onDone` hands it on.
 */
export function useRecorder(handlers: {
  onDone: (audio: Blob, seconds: number) => void;
  onProblem: (problem: RecorderProblem) => void;
}) {
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const active = useRef<Active | null>(null);
  const starting = useRef(false);
  /** False once the page is left (or hidden by Next.js). */
  const onPage = useRef(true);
  const latest = useRef(handlers);

  useEffect(() => {
    latest.current = handlers;
  });

  // Leaving the page while recording: release the mic and drop the note.
  useEffect(() => {
    onPage.current = true;
    return () => {
      onPage.current = false;
      const a = active.current;
      if (!a) return;
      a.cancelled = true;
      finish(a);
      if (a.recorder.state !== "inactive") a.recorder.stop();
    };
  }, []);

  function finish(a: Active) {
    a.timers.forEach((t) => window.clearInterval(t));
    a.stream.getTracks().forEach((t) => t.stop());
    if (active.current === a) active.current = null;
  }

  async function start() {
    if (active.current || starting.current) return;
    if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      latest.current.onProblem("unsupported");
      return;
    }
    starting.current = true;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      const name = error instanceof Error ? error.name : "";
      latest.current.onProblem(
        name === "NotAllowedError" || name === "SecurityError"
          ? "blocked"
          : name === "NotFoundError" || name === "OverconstrainedError"
            ? "no-mic"
            : "failed",
      );
      return;
    } finally {
      starting.current = false;
    }

    // The vendor left while the browser was asking for the mic: don't record.
    if (!onPage.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    let recorder: MediaRecorder;
    try {
      const mimeType = PREFERRED_TYPES.find((t) => MediaRecorder.isTypeSupported?.(t));
      recorder = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 32_000 } : undefined);
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      latest.current.onProblem("failed");
      return;
    }

    const chunks: Blob[] = [];
    const a: Active = { recorder, stream, started: Date.now(), timers: [], cancelled: false };
    recorder.addEventListener("dataavailable", (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    });
    recorder.addEventListener("stop", () => {
      const seconds = Math.min((Date.now() - a.started) / 1000, MAX_AUDIO_SECONDS);
      finish(a);
      setRecording(false);
      if (a.cancelled) return;
      const audio = new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type || "audio/webm" });
      if (seconds < MIN_SECONDS || audio.size === 0) latest.current.onProblem("too-short");
      else latest.current.onDone(audio, seconds);
    });

    active.current = a;
    recorder.start();
    setElapsed(0);
    setRecording(true);
    a.timers.push(
      window.setInterval(() => {
        const s = (Date.now() - a.started) / 1000;
        setElapsed(s);
        if (s >= MAX_AUDIO_SECONDS) stop();
      }, 200),
    );
  }

  function stop() {
    const a = active.current;
    if (a && a.recorder.state !== "inactive") a.recorder.stop();
  }

  return { recording, elapsed, toggle: () => (active.current ? stop() : void start()) };
}

/** 0:07 */
export function clock(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
