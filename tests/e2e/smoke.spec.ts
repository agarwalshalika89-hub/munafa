import { expect, test, type Page } from "@playwright/test";

/**
 * Smoke tests for the demo page and the ledger, at 360px and 1280px (see the
 * projects in playwright.config.ts). Step A of /api/voice is stubbed here so
 * Claude is never called; Step B, the ledger and the reset run for real
 * against the fake Supabase (tests/e2e/fake-supabase.mjs).
 */

const DEMO_VENDOR = "00000000-0000-0000-0000-000000000001";

type StubEntry = { type: string; item: string | null; amount: number | null; counterparty?: string | null };
type StubAnswer = { entries: StubEntry[]; needs_clarification?: boolean; question?: string | null };

const NORMAL_DAY: StubAnswer = {
  entries: [
    { type: "stock_purchase", item: "aloo", amount: 280 },
    { type: "stock_purchase", item: "tel", amount: 110 },
    { type: "stock_purchase", item: "dhaniya-pudina", amount: 40 },
    { type: "running_cost", item: "auto", amount: 50 },
    { type: "sale", item: null, amount: 1400 },
  ],
};

/** Answer Step A with `answer`; let Step B (confirm=true) through to the real route. */
async function stubStepA(page: Page, answer: StubAnswer) {
  await page.route("**/api/voice", async (route) => {
    const body = route.request().postData() ?? "";
    if (body.includes('name="confirm"')) return route.continue();
    const text = /name="text"\r\n\r\n([\s\S]*?)\r\n--/.exec(body)?.[1] ?? "";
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
async function recordSpeech(page: Page) {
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
async function fakeMic(page: Page, { blocked = false } = {}) {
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

async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "page scrolls sideways").toBeLessThanOrEqual(0);
}

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) <= 900;

/** The ledger panel; on phones, opens the sheet first. */
async function openLedger(page: Page) {
  if (isPhone(page)) await page.getByRole("button", { name: /Raju ka khata dekho/ }).click();
  const ledger = page.getByRole("region", { name: "Raju ka khata" });
  await expect(ledger).toBeVisible();
  return ledger;
}

test.beforeEach(async ({ request }) => {
  // Start every test from the seed data.
  expect((await request.post("/api/demo/reset")).ok()).toBe(true);
});

test("demo page loads with the chat, chips and mic", async ({ page }, testInfo) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Try Munafa" })).toBeVisible();
  await expect(page.getByText("Namaste Raju! Aaj ka hisaab bhejiye.")).toBeVisible();
  for (const chip of ["Normal din", "Udhaar wala din", "Kharab maal wala din"]) {
    await expect(page.getByRole("button", { name: new RegExp(chip) })).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Voice note" })).toBeEnabled();
  await expect(page.getByText("This is a demo. Real vendors use Munafa on WhatsApp.")).toBeVisible();

  if (isPhone(page)) {
    await expect(page.getByRole("region", { name: "Raju ka khata" })).toBeHidden();
  } else {
    await expect(page.getByRole("region", { name: "Raju ka khata" })).toBeVisible();
  }
  await expectNoSidewaysScroll(page);
  await page.screenshot({ path: testInfo.outputPath("demo.png") });

  const ledger = await openLedger(page);
  await expect(ledger.getByText("Pichhle 7 din ka munafa")).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.screenshot({ path: testInfo.outputPath("demo-ledger.png") });
});

test("chip → read-back → Badlo → Sahi hai saves and highlights the entries", async ({ page }, testInfo) => {
  await recordSpeech(page);
  await stubStepA(page, NORMAL_DAY);
  await page.goto("/");

  await page.getByRole("button", { name: /Normal din/ }).click();
  await expect(page.getByText("aaj aloo 280 ka liya, tel 110, dhaniya pudina 40, auto 50. bikri 1400 hui")).toBeVisible();
  await expect(page.getByText("Maine yeh samjha:")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("read-back.png") });

  // Badlo: change aloo from 280 to 300.
  await page.getByRole("button", { name: "Badlo", exact: true }).click();
  await page.getByLabel(/Aloo Rakam/).fill("300");
  const confirm = page.waitForRequest((r) => r.url().endsWith("/api/voice") && (r.postData() ?? "").includes('name="confirm"'));
  await page.getByRole("button", { name: "Sahi hai", exact: true }).click();
  const sent = (await confirm).postData() ?? "";
  const entries = JSON.parse(/name="entries"\r\n\r\n([\s\S]*?)\r\n--/.exec(sent)?.[1] ?? "[]");
  expect(entries.map((e: { amount: number }) => e.amount)).toEqual([300, 110, 40, 50, 1400]);

  // The reply comes from the real Step B: totals from the (fake) database.
  await expect(page.getByText("Aaj ki bikri ₹1,400, kharcha ₹500, munafa ₹900.", { exact: false })).toBeVisible();
  await expect(page.getByText("Today's sales ₹1,400, costs ₹500, profit ₹900.", { exact: false })).toBeVisible();
  await expect(page.getByText("✓ Khata mein likh diya")).toBeVisible();

  await page.locator("[aria-live] button[aria-label='Sunao']").click();
  const spoken = await page.evaluate(() => (window as unknown as { __spoken: { text: string; lang: string }[] }).__spoken);
  expect(spoken).toEqual([{ text: expect.stringContaining("आज की बिक्री 1,400 रुपये, खर्चा 500 रुपये, मुनाफ़ा 900 रुपये।"), lang: "hi-IN" }]);

  const ledger = await openLedger(page);
  await expect(ledger.getByText("₹900").first()).toBeVisible();
  const highlighted = ledger.locator("li.bg-green-100");
  await expect(highlighted).toHaveCount(5);
  await page.screenshot({ path: testInfo.outputPath("ledger-highlight.png") });
  // The highlight lasts 2 seconds.
  await expect(highlighted).toHaveCount(0, { timeout: 4000 });
  await expectNoSidewaysScroll(page);
});

test("voice note → 'Maine suna' → read-back → Sahi hai saves as voice", async ({ page }, testInfo) => {
  await fakeMic(page);
  const HEARD = "aaj aloo 280 ka liya, tel 110, dhaniya pudina 40, auto 50. bikri 1400 hui";
  await page.route("**/api/voice", async (route) => {
    const body = route.request().postData() ?? "";
    if (body.includes('name="confirm"')) return route.continue();
    expect(body).toContain('name="audio"; filename="voice-note.webm"');
    const entries = NORMAL_DAY.entries.map((e) => ({ quantity: null, unit: null, counterparty: null, paid_by: null, ...e }));
    await route.fulfill({ json: { transcript: HEARD, heard: HEARD, entries, needs_clarification: false, question: null, saved: false } });
  });
  await page.goto("/");

  await page.getByRole("button", { name: "Voice note" }).click();
  await expect(page.getByRole("timer", { name: "Recording" })).toContainText("/ 0:30");
  // While recording, the chips and the text box wait.
  await expect(page.getByRole("button", { name: /Normal din/ })).toBeDisabled();
  await page.waitForTimeout(1300);
  await page.screenshot({ path: testInfo.outputPath("recording.png") });
  await page.getByRole("button", { name: "Voice note rokiye" }).click();

  await expect(page.getByRole("button", { name: "Voice note suniye" })).toBeVisible();
  await expect(page.getByText(`Maine suna: ${HEARD}`)).toBeVisible();
  await expect(page.getByText("Maine yeh samjha:")).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.screenshot({ path: testInfo.outputPath("voice-read-back.png") });

  const confirm = page.waitForRequest((r) => r.url().endsWith("/api/voice") && (r.postData() ?? "").includes('name="confirm"'));
  await page.getByRole("button", { name: "Sahi hai", exact: true }).click();
  expect((await confirm).postData()).toMatch(/name="source"\r\n\r\nvoice\r\n/);
  await expect(page.getByText("Aaj ki bikri ₹1,400, kharcha ₹480, munafa ₹920.", { exact: false })).toBeVisible();
  await expect(page.getByText("✓ Khata mein likh diya")).toBeVisible();
});

test("a voice note that wasn't heard asks the vendor to repeat", async ({ page }) => {
  await fakeMic(page);
  await page.route("**/api/voice", (route) =>
    route.fulfill({ status: 422, json: { error: "Awaaz saaf nahi aayi, dobara boliye ya likh dijiye.", code: "not_heard" } }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Voice note" }).click();
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: "Voice note rokiye" }).click();
  await expect(page.getByText("Awaaz saaf nahi aayi, dobara boliye ya likh dijiye.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message" })).toBeEnabled();
});

test("a blocked mic gets a friendly message and typing still works", async ({ page }) => {
  await fakeMic(page, { blocked: true });
  await stubStepA(page, NORMAL_DAY);
  await page.goto("/");
  await page.getByRole("button", { name: "Voice note" }).click();
  await expect(page.getByText("Mic ki ijaazat nahi mili. Browser mein mic allow kijiye, ya likh kar bhejiye.")).toBeVisible();

  await page.getByRole("button", { name: /Normal din/ }).click();
  await expect(page.getByText("Maine yeh samjha:")).toBeVisible();
});

/** The value of one multipart form field in a request body. */
const field = (body: string, name: string) => new RegExp(`name="${name}"\r\n\r\n([\\s\\S]*?)\r\n--`).exec(body)?.[1] ?? null;

const stub = (e: StubEntry) => ({ quantity: null, unit: null, counterparty: null, paid_by: null, ...e });

test("an answer is sent as a thread with the original message, not joined to it", async ({ page }) => {
  const bodies: string[] = [];
  await page.route("**/api/voice", async (route) => {
    const body = route.request().postData() ?? "";
    if (body.includes('name="confirm"')) return route.continue();
    bodies.push(body);
    const json =
      bodies.length === 1
        ? { transcript: "aloo liya", thread: { message: "aloo liya", clarifications: [] }, entries: [], needs_clarification: true, question: "Aloo kitne ka tha?", saved: false }
        : {
            transcript: "aloo liya\nSawaal: Aloo kitne ka tha?\nJawab: 300",
            thread: { message: "aloo liya", clarifications: [{ question: "Aloo kitne ka tha?", answer: "300" }] },
            entries: [stub({ type: "stock_purchase", item: "aloo", amount: 300 })],
            needs_clarification: false,
            question: null,
            saved: false,
          };
    await route.fulfill({ json });
  });
  await page.goto("/");
  const input = page.getByRole("textbox", { name: "Message" });
  await input.fill("aloo liya");
  await input.press("Enter");
  await expect(page.getByText("Aloo kitne ka tha?")).toBeVisible();

  await input.fill("300");
  await input.press("Enter");
  await expect(page.getByText("Maine yeh samjha:")).toBeVisible();
  expect(field(bodies[1], "text")).toBe("300");
  expect(JSON.parse(field(bodies[1], "thread") ?? "null")).toEqual({ message: "aloo liya", clarifications: [], question: "Aloo kitne ka tha?" });

  // The whole thread is saved as the transcript.
  const confirm = page.waitForRequest((r) => (r.postData() ?? "").includes('name="confirm"'));
  await page.getByRole("button", { name: "Sahi hai", exact: true }).click();
  expect(field((await confirm).postData() ?? "", "transcript")).toBe("aloo liya\r\nSawaal: Aloo kitne ka tha?\r\nJawab: 300");
});

test("an amount still missing after the one question must be filled before Sahi hai", async ({ page }, testInfo) => {
  await stubStepA(page, {
    entries: [
      { type: "stock_purchase", item: "aloo", amount: 300 },
      { type: "stock_purchase", item: "tel", amount: null },
    ],
  });
  await page.goto("/");
  const input = page.getByRole("textbox", { name: "Message" });
  await input.fill("aloo 300, tel bhi liya");
  await input.press("Enter");

  const sahiHai = page.getByRole("button", { name: "Sahi hai", exact: true });
  const tel = page.getByLabel(/Tel Rakam/);
  await expect(tel).toHaveValue("");
  await expect(sahiHai).toBeDisabled();
  await expect(page.getByText("Khaali jagah bhariye, phir Sahi hai dabaiye.")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("empty-amount.png") });

  await tel.fill("120");
  await expect(sahiHai).toBeEnabled();
  const confirm = page.waitForRequest((r) => (r.postData() ?? "").includes('name="confirm"'));
  await sahiHai.click();
  const entries = JSON.parse(field((await confirm).postData() ?? "", "entries") ?? "[]");
  expect(entries.map((e: { amount: number }) => e.amount)).toEqual([300, 120]);
  await expect(page.getByText("✓ Khata mein likh diya")).toBeVisible();
});

test("a day with only costs is noted, with no nuksaan anywhere", async ({ page }, testInfo) => {
  await recordSpeech(page);
  await stubStepA(page, {
    entries: [
      { type: "running_cost", item: "auto", amount: 400 },
      { type: "stock_purchase", item: "aloo", amount: 200 },
      { type: "stock_purchase", item: "tel", amount: 300 },
    ],
  });
  await page.goto("/");
  const input = page.getByRole("textbox", { name: "Message" });
  await input.fill("auto 400, aloo 200, tel 300");
  await input.press("Enter");
  await page.getByRole("button", { name: "Sahi hai", exact: true }).click();

  await expect(page.getByText("Kharcha ₹900 likh liya. Bikri baad mein bhej dijiye.")).toBeVisible();
  await expect(page.getByText("Costs ₹900 noted. Send today's sales later.")).toBeVisible();
  await page.locator("[aria-live] button[aria-label='Sunao']").click();
  const spoken = await page.evaluate(() => (window as unknown as { __spoken: { text: string }[] }).__spoken);
  expect(spoken[0].text).toBe("खर्चा 900 रुपये लिख लिया। बिक्री बाद में भेज दीजिए।");

  const ledger = await openLedger(page);
  await expect(ledger.getByRole("heading", { name: "Aaj ka kharcha" })).toBeVisible();
  await expect(ledger.getByText("Bikri abhi baaki hai")).toBeVisible();
  await expect(ledger.getByText(/nuksaan/i)).toHaveCount(0);
  // Today's chart bar waits for a sale too: no red −₹900.
  await expect(ledger.getByText("−₹900")).toHaveCount(0);
  await expect(page.getByText(/nuksaan/i)).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("costs-only.png") });
});

test("a day with nothing to record gets a friendly reply and no card", async ({ page }) => {
  await stubStepA(page, { entries: [] });
  await page.goto("/");
  const input = page.getByRole("textbox", { name: "Message" });
  await input.fill("aaj kuch nahi becha, baarish thi");
  await input.press("Enter");
  await expect(page.getByText("Theek hai, aaj koi entry nahi")).toBeVisible();
  await expect(page.getByText("Maine yeh samjha:")).toHaveCount(0);
});

test("a failed request keeps the typed text", async ({ page }) => {
  await page.route("**/api/voice", (route) => route.fulfill({ status: 502, json: { error: "x" } }));
  await page.goto("/");
  const input = page.getByRole("textbox", { name: "Message" });
  await input.fill("aloo 100");
  await input.press("Enter");
  await expect(page.getByText("Kuch gadbad hui, dobara bhejiye")).toBeVisible();
  await expect(input).toHaveValue("aloo 100");
});

test("demo reset clears the chat and the saved entries", async ({ page }) => {
  await stubStepA(page, NORMAL_DAY);
  await page.goto("/");
  await page.getByRole("button", { name: /Normal din/ }).click();
  await page.getByRole("button", { name: "Sahi hai", exact: true }).click();
  await expect(page.getByText("✓ Khata mein likh diya")).toBeVisible();

  await page.getByRole("button", { name: "Demo reset karo" }).click();
  await expect(page.getByText("Maine yeh samjha:")).toHaveCount(0);
  await expect(page.getByText("Namaste Raju! Aaj ka hisaab bhejiye.")).toBeVisible();
  const ledger = await openLedger(page);
  await expect(ledger.getByText("Aaj abhi koi entry nahi")).toBeVisible();
});

test("ledger page loads with full rupee chart labels", async ({ page }, testInfo) => {
  await page.goto(`/ledger/${DEMO_VENDOR}`);
  await expect(page.getByText("Raju Chaat Corner")).toBeVisible();
  const chart = page.locator("section", { hasText: "Pichhle 7 din ka munafa" });
  await expect(chart.getByText("−₹1,080")).toBeVisible();
  await expect(chart.getByText(/₹\d+(\.\d)?K/)).toHaveCount(0);
  await expectNoSidewaysScroll(page);
  await page.screenshot({ path: testInfo.outputPath("ledger.png"), fullPage: true });
});

test("ledger page for any other vendor is not found", async ({ page }) => {
  await page.goto("/ledger/00000000-0000-0000-0000-000000000002");
  await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();
});

test("eval page refuses a wrong password and shows the score", async ({ page }, testInfo) => {
  await page.goto("/eval");
  await page.getByLabel("Password").fill("wrong");
  await page.getByRole("button", { name: "Run" }).click();
  // The real route checks the password; no case is run.
  await expect(page.getByText("Wrong password")).toBeVisible();

  // Stub the per-case calls so Claude is never called; the password check stays real.
  await page.route("**/api/eval", async (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}");
    if (body.caseId === undefined) return route.continue();
    const pass = body.caseId !== 15;
    await route.fulfill({ json: { id: body.caseId, pass, differences: pass ? [] : ["extra: stock_purchase 200"], ms: 5 } });
  });
  await page.getByLabel("Password").fill("e2e-password");
  await page.getByRole("button", { name: "Run" }).click();
  await expect(page.getByText(/28\/29 passed/)).toBeVisible();
  await expect(page.getByRole("row", { name: /bikri 2000/ })).toContainText("Q: Bikri 2000 hi thi? A: nahi, 2900");
  await expect(page.getByText(/in \d+\.\ds/)).toBeVisible();
  await expect(page.getByRole("row", { name: /total kharcha 200/ })).toContainText("extra: stock_purchase 200");
  await expectNoSidewaysScroll(page);
  await page.screenshot({ path: testInfo.outputPath("eval.png"), fullPage: true });
});
