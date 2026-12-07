import { describe, expect, it } from "vitest";
import { audioDurationSeconds, sniffAudioFormat } from "@/lib/audio";
import { mp4, oggOpus, wav, webm } from "../helpers/audio-fixtures";

describe("sniffAudioFormat", () => {
  it("knows each format by its first bytes", () => {
    expect(sniffAudioFormat(webm(5))).toBe("webm");
    expect(sniffAudioFormat(oggOpus(5))).toBe("ogg");
    expect(sniffAudioFormat(mp4(5))).toBe("mp4");
  });

  it("refuses anything else, whatever it's called", () => {
    expect(sniffAudioFormat(wav())).toBeNull();
    expect(sniffAudioFormat(new TextEncoder().encode("aloo 300, bikri 1350 hello there"))).toBeNull();
    expect(sniffAudioFormat(new Uint8Array(4))).toBeNull();
  });
});

describe("audioDurationSeconds", () => {
  it("reads Ogg/Opus from the last page, minus pre-skip", () => {
    expect(audioDurationSeconds(oggOpus(12), "ogg")).toBeCloseTo(12, 3);
    expect(audioDurationSeconds(oggOpus(45, 3840), "ogg")).toBeCloseTo(45, 3);
  });

  it("reads MP4 from mvhd, and from mehd when the file is fragmented", () => {
    expect(audioDurationSeconds(mp4(12), "mp4")).toBeCloseTo(12, 3);
    expect(audioDurationSeconds(mp4(31, { fragmented: true }), "mp4")).toBeCloseTo(31, 3);
  });

  it("reads WebM from Duration, or from the last block when the recorder left it out", () => {
    expect(audioDurationSeconds(webm(12, { withDuration: true }), "webm")).toBeCloseTo(12, 3);
    expect(audioDurationSeconds(webm(12), "webm")).toBeCloseTo(11.98, 2);
    expect(audioDurationSeconds(webm(40), "webm")).toBeCloseTo(39.98, 2);
  });

  it("returns null when the file doesn't say, instead of guessing", () => {
    expect(audioDurationSeconds(webm(12).subarray(0, 40), "webm")).toBeNull();
    expect(audioDurationSeconds(mp4(12).subarray(0, 30), "mp4")).toBeNull();
    expect(audioDurationSeconds(new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 0, 0, 0, 0, 0, 0, 0]), "ogg")).toBeNull();
  });
});
