import { expect, type Page } from "@playwright/test";

/** Fakes and checks shared by the smoke tests. */

export type StubEntry = { type: string; item: string | null; amount: number | null; counterparty?: string | null };
export type StubAnswer = { entries: StubEntry[]; needs_clarification?: boolean; question?: string | null };

export const NORMAL_DAY: StubAnswer = {
  entries: [
    { type: "stock_purchase", item: "aloo", amount: 280 },
    { type: "stock_purchase", item: "tel", amount: 110 },
    { type: "stock_purchase", item: "dhaniya-pudina", amount: 40 },
    { type: "running_cost", item: "auto", amount: 50 },
    { type: "sale", item: null, amount: 1400 },
  ],
};

/** Answer Step A with `answer`; let Step B (confirm=true) through to the real route. */
export async function stubStepA(page: Page, answer: StubAnswer) {
  await page.route("**/api/voice", async (route) => {
    const body = route.request().postData() ?? "";
    if (body.includes('name="confirm"')) return route.continue();
    const text = /name="text"\r\n\r\n([\s\S]*?)\r\n--/.exec(body)?.[1] ?? "bikri 1400 (voice note)";
    await route.fulfill({
      json: {
        transcript: text,
        thread: { message: text, clarifications: [] },
        entries: answer.entries.map((e) => ({ quantity: null, unit: null, counterparty: null, paid_by: null, ...e })),
        needs_clarification: answer.needs_clarification ?? false,
        question: answer.question ?? null,
        saved: false,
      },
    });
  });
}

/** Record what the 🔊 buttons would say, instead of making sound. */
export async function recordSpeech(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __spoken: { text: string; lang: string }[] };
    w.__spoken = [];
    class FakeUtterance {
      lang = "";
      voice: unknown = null;
      constructor(public text: string) {}
    }
    Object.defineProperty(window, "SpeechSynthesisUtterance", { value: FakeUtterance });
    Object.defineProperty(window, "speechSynthesis", {
      value: { getVoices: () => [], cancel() {}, speak: (u: FakeUtterance) => w.__spoken.push({ text: u.text, lang: u.lang }) },
    });
  });
}

/**
 * A fake microphone: getUserMedia either works or is blocked, and MediaRecorder
 * hands back a tiny WebM header when stopped. Nothing real is recorded.
 */
export async function fakeMic(page: Page, { blocked = false } = {}) {
  await page.addInitScript((isBlocked) => {
    const track = { stop() {} };
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: async () => {
          if (isBlocked) throw new DOMException("Permission denied", "NotAllowedError");
          return { getTracks: () => [track] };
        },
      },
    });
    class FakeRecorder extends EventTarget {
      static isTypeSupported = (t: string) => t.startsWith("audio/webm");
      state = "inactive";
      mimeType = "audio/webm;codecs=opus";
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        const data = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0, 0, 0])], { type: this.mimeType });
        this.dispatchEvent(Object.assign(new Event("dataavailable"), { data }));
        this.dispatchEvent(new Event("stop"));
      }
    }
    Object.defineProperty(window, "MediaRecorder", { value: FakeRecorder });
  }, blocked);
}

export async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "page scrolls sideways").toBeLessThanOrEqual(0);
}
