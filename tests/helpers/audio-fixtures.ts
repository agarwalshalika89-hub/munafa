/**
 * Tiny voice-note files with the right container headers and a known length,
 * for the audio checks in src/lib/audio.ts. They hold no real sound.
 */

const bytes = (...parts: (number[] | Uint8Array | string)[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : [...p])));

const u16le = (n: number) => [n & 0xff, (n >> 8) & 0xff];
const u32le = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
const u64le = (n: number) => [...u32le(n % 2 ** 32), ...u32le(Math.floor(n / 2 ** 32))];
const u16be = (n: number) => [(n >> 8) & 0xff, n & 0xff];
const u32be = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];

// ------------------------------------------------------------------ Ogg/Opus (WhatsApp, Firefox)

function oggPage(granule: number, packet: Uint8Array, type = 0) {
  return bytes("OggS", [0, type], u64le(granule), u32le(1), u32le(0), u32le(0), [1, packet.length], packet);
}

export function oggOpus(seconds: number, preSkip = 312): Uint8Array {
  const head = bytes("OpusHead", [1, 1], u16le(preSkip), u32le(48000), [0, 0, 0]);
  const tags = bytes("OpusTags", u32le(0), u32le(0));
  return bytes(oggPage(0, head, 2), oggPage(0, tags), oggPage(Math.round(seconds * 48000) + preSkip, new Uint8Array(10), 4));
}

// ------------------------------------------------------------------ MP4/M4A (Safari, iPhone)

const box = (type: string, ...content: (number[] | Uint8Array)[]) => {
  const body = bytes(...content);
  return bytes(u32be(body.length + 8), type, body);
};

/** fragmented: Safari's recorder leaves mvhd at 0 and puts the length in mvex/mehd. */
export function mp4(seconds: number, { fragmented = false } = {}): Uint8Array {
  const timescale = 1000;
  const ms = Math.round(seconds * timescale);
  const mvhd = box("mvhd", [0, 0, 0, 0], u32be(0), u32be(0), u32be(timescale), u32be(fragmented ? 0 : ms), new Uint8Array(80));
  const mvex = box("mvex", box("mehd", [0, 0, 0, 0], u32be(ms)));
  const moov = box("moov", mvhd, ...(fragmented ? [mvex] : []));
  return bytes(box("ftyp", bytes("M4A "), u32be(0), bytes("isomM4A ")), moov, box("mdat", new Uint8Array(16)));
}

// ------------------------------------------------------------------ WebM (Chrome, Firefox, Android)

const el = (id: number[], content: Uint8Array | number[]) => bytes(id, [0x80 | content.length], content);
const UNKNOWN_SIZE = [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
const simpleBlock = (relMs: number) => el([0xa3], bytes([0x81], u16be(relMs & 0xffff), [0x80], [0, 0, 0]));
const cluster = (timeMs: number, ...relMs: number[]) =>
  bytes([0x1f, 0x43, 0xb6, 0x75], UNKNOWN_SIZE, el([0xe7], u32be(timeMs)), ...relMs.map(simpleBlock));

/** withDuration: false is what MediaRecorder writes (no Duration, clusters of unknown size). */
export function webm(seconds: number, { withDuration = false } = {}): Uint8Array {
  const ms = Math.round(seconds * 1000);
  const duration = new Uint8Array(8);
  new DataView(duration.buffer).setFloat64(0, ms);
  const info = el([0x15, 0x49, 0xa9, 0x66], bytes(el([0x2a, 0xd7, 0xb1], [0x0f, 0x42, 0x40]), withDuration ? el([0x44, 0x89], duration) : []));
  const header = el([0x1a, 0x45, 0xdf, 0xa3], el([0x42, 0x82], bytes("webm")));
  // Blocks every 20 ms would be realistic; a few, with the last one 20 ms before the end, are enough.
  return bytes(header, [0x18, 0x53, 0x80, 0x67], UNKNOWN_SIZE, info, cluster(0, 0, 20, 40), cluster(Math.max(0, ms - 1000), 500, 980));
}

/** A RIFF/WAVE header: real audio, but not a format browsers or WhatsApp send. */
export const wav = () => bytes("RIFF", u32le(36), "WAVEfmt ", u32le(16), new Uint8Array(20));

export const blob = (data: Uint8Array, type: string) => new Blob([data as BlobPart], { type });
