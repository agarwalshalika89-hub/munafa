/**
 * Checks on a voice note before it is sent for speech-to-text: which container
 * it really is (from its first bytes, not the name or type the client gave)
 * and, where the file says so, how long it is. Pure functions, no I/O.
 */

export const MAX_AUDIO_BYTES = 2 * 1024 * 1024;
/** Sarvam's synchronous speech-to-text takes at most 30 seconds. */
export const MAX_AUDIO_SECONDS = 30;
/** Recorders stop a few milliseconds late; don't reject a note for that. */
export const AUDIO_SECONDS_TOLERANCE = 0.5;

/** The reply when speech-to-text fails or hears nothing (shown by the route and the chat). */
export const NOT_HEARD = "Awaaz saaf nahi aayi, dobara boliye ya likh dijiye.";

export type AudioFormat = "webm" | "ogg" | "mp4";

/** What to call the file and which type to send, per format. */
export const AUDIO_FORMATS: Record<AudioFormat, { mime: string; ext: string }> = {
  webm: { mime: "audio/webm", ext: "webm" },
  ogg: { mime: "audio/ogg", ext: "ogg" },
  mp4: { mime: "audio/mp4", ext: "m4a" },
};

/** WebM (Chrome, Firefox, Android), Ogg/Opus (WhatsApp, Firefox) or MP4/M4A (Safari, iPhone). */
export function sniffAudioFormat(bytes: Uint8Array): AudioFormat | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return "webm";
  if (ascii(bytes, 0, 4) === "OggS") return "ogg";
  if (ascii(bytes, 4, 8) === "ftyp") return "mp4";
  return null;
}

/** The note's length in seconds, or null when the file doesn't say. */
export function audioDurationSeconds(bytes: Uint8Array, format: AudioFormat): number | null {
  try {
    const seconds = format === "webm" ? webmDuration(bytes) : format === "ogg" ? oggOpusDuration(bytes) : mp4Duration(bytes);
    return seconds !== null && Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
  } catch {
    return null;
  }
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.subarray(start, end));
}

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

// ---------------------------------------------------------------- Ogg / Opus

/** Opus always runs at 48 kHz: the last page's granule position, minus pre-skip. */
function oggOpusDuration(bytes: Uint8Array): number | null {
  const dv = view(bytes);
  const head = indexOf(bytes, "OpusHead", 0, Math.min(bytes.length, 512));
  if (head < 0 || head + 12 > bytes.length) return null;
  const preSkip = dv.getUint16(head + 10, true);

  for (let i = bytes.length - 27; i >= 0; i--) {
    if (bytes[i] === 0x4f && ascii(bytes, i, i + 4) === "OggS") {
      const granule = dv.getBigInt64(i + 6, true);
      if (granule < BigInt(0)) continue; // -1: no packet ends on this page
      return Math.max(0, Number(granule) - preSkip) / 48000;
    }
  }
  return null;
}

function indexOf(bytes: Uint8Array, text: string, from: number, to: number): number {
  outer: for (let i = from; i + text.length <= to; i++) {
    for (let j = 0; j < text.length; j++) if (bytes[i + j] !== text.charCodeAt(j)) continue outer;
    return i;
  }
  return -1;
}

// ---------------------------------------------------------------- MP4 / M4A

type Box = { type: string; start: number; end: number };

function* boxes(bytes: Uint8Array, start: number, end: number): Generator<Box> {
  const dv = view(bytes);
  let pos = start;
  while (pos + 8 <= end) {
    let size = dv.getUint32(pos);
    const type = ascii(bytes, pos + 4, pos + 8);
    let header = 8;
    if (size === 1) {
      if (pos + 16 > end) return;
      size = Number(dv.getBigUint64(pos + 8));
      header = 16;
    } else if (size === 0) {
      size = end - pos;
    }
    if (size < header) return;
    yield { type, start: pos + header, end: Math.min(pos + size, end) };
    pos += size;
  }
}

function child(bytes: Uint8Array, parent: Box, type: string): Box | null {
  for (const b of boxes(bytes, parent.start, parent.end)) if (b.type === type) return b;
  return null;
}

/** moov/mvhd duration; for fragmented files (Safari's recorder), moov/mvex/mehd. */
function mp4Duration(bytes: Uint8Array): number | null {
  const dv = view(bytes);
  let moov: Box | null = null;
  for (const b of boxes(bytes, 0, bytes.length)) if (b.type === "moov") moov = b;
  if (!moov) return null;
  const mvhd = child(bytes, moov, "mvhd");
  if (!mvhd) return null;

  const v1 = bytes[mvhd.start] === 1;
  const timescale = dv.getUint32(mvhd.start + (v1 ? 20 : 12));
  const duration = v1 ? Number(dv.getBigUint64(mvhd.start + 24)) : dv.getUint32(mvhd.start + 16);
  if (!timescale) return null;
  const unknown = v1 ? duration >= Number.MAX_SAFE_INTEGER : duration === 0xffffffff;
  if (duration > 0 && !unknown) return duration / timescale;

  const mvex = child(bytes, moov, "mvex");
  const mehd = mvex && child(bytes, mvex, "mehd");
  if (!mehd) return null;
  const fragment = bytes[mehd.start] === 1 ? Number(dv.getBigUint64(mehd.start + 4)) : dv.getUint32(mehd.start + 4);
  return fragment > 0 ? fragment / timescale : null;
}

// ---------------------------------------------------------------- WebM

const EBML_SEGMENT = 0x18538067;
const EBML_CLUSTER = 0x1f43b675;
const EBML_INFO = 0x1549a966;
const EBML_BLOCK_GROUP = 0xa0;
const EBML_TIMECODE_SCALE = 0x2ad7b1;
const EBML_DURATION = 0x4489;
const EBML_CLUSTER_TIMECODE = 0xe7;
const EBML_SIMPLE_BLOCK = 0xa3;
const EBML_BLOCK = 0xa1;
/** Elements whose children we read. Everything else is skipped by its size. */
const EBML_MASTERS = new Set([EBML_SEGMENT, EBML_CLUSTER, EBML_INFO, EBML_BLOCK_GROUP]);

/** A variable-length integer: [value, length]. keepMarker for element ids. */
function vint(bytes: Uint8Array, pos: number, keepMarker: boolean): [number, number, boolean] | null {
  const first = bytes[pos];
  if (first === undefined || first === 0) return null;
  const length = Math.clz32(first) - 23; // 1..8
  if (pos + length > bytes.length) return null;
  let value = keepMarker ? first : first & (0xff >> length);
  let allOnes = value === (0xff >> length);
  for (let i = 1; i < length; i++) {
    value = value * 256 + bytes[pos + i];
    if (bytes[pos + i] !== 0xff) allOnes = false;
  }
  return [value, length, !keepMarker && allOnes];
}

/**
 * Info/Duration when the recorder wrote it; otherwise the last block's time.
 * Browser recorders (MediaRecorder) leave out Duration and write clusters of
 * unknown size, so this walks the elements flat instead of as a tree.
 */
function webmDuration(bytes: Uint8Array): number | null {
  const dv = view(bytes);
  let scale = 1_000_000; // nanoseconds per tick
  let declared: number | null = null;
  let clusterTime = 0;
  let lastBlock: number | null = null;

  let pos = 0;
  while (pos < bytes.length) {
    const id = vint(bytes, pos, true);
    if (!id) break;
    const size = vint(bytes, pos + id[1], false);
    if (!size) break;
    const start = pos + id[1] + size[1];
    const [elementId] = id;
    const [length, , unknownSize] = size;

    if (EBML_MASTERS.has(elementId)) {
      pos = start;
      continue;
    }
    if (unknownSize || start + length > bytes.length) break;

    if (elementId === EBML_TIMECODE_SCALE) scale = readUint(bytes, start, length) || scale;
    else if (elementId === EBML_DURATION) declared = length === 4 ? dv.getFloat32(start) : length === 8 ? dv.getFloat64(start) : null;
    else if (elementId === EBML_CLUSTER_TIMECODE) clusterTime = readUint(bytes, start, length);
    else if (elementId === EBML_SIMPLE_BLOCK || elementId === EBML_BLOCK) {
      const track = vint(bytes, start, false);
      if (track && start + track[1] + 2 <= start + length) {
        const time = clusterTime + dv.getInt16(start + track[1]);
        lastBlock = lastBlock === null ? time : Math.max(lastBlock, time);
      }
    }
    pos = start + length;
  }

  const ticks = declared && declared > 0 ? declared : lastBlock;
  return ticks === null ? null : (ticks * scale) / 1e9;
}

function readUint(bytes: Uint8Array, start: number, length: number): number {
  let value = 0;
  for (let i = 0; i < length; i++) value = value * 256 + bytes[start + i];
  return value;
}
