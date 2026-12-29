import { expect, test, type Page } from "@playwright/test";
import { expectNoSidewaysScroll, fakeMic, NORMAL_DAY, recordSpeech, stubStepA } from "./helpers";

/** The app shell (bottom bar), Home, Bolo and the installable app. */

const bar = (page: Page) => page.getByRole("navigation", { name: "Munafa" });
const bolo = (page: Page) => bar(page).getByRole("button");

/** Save a normal day (sales 1,400, costs 480) straight through the real Step B. */
async function saveNormalDay(page: Page) {
  const entries = NORMAL_DAY.entries.map((e) => ({ quantity: null, unit: null, counterparty: null, paid_by: null, ...e }));
  const res = await page.request.post("/api/voice", {
    multipart: { vendor_id: "00000000-0000-0000-0000-000000000001", channel: "web_demo", confirm: "true", transcript: "x", entries: JSON.stringify(entries) },
  });
  expect(res.ok()).toBe(true);
}

test.beforeEach(async ({ request }) => {
  expect((await request.post("/api/demo/reset")).ok()).toBe(true);
});

test("Home before any entry today", async ({ page }, testInfo) => {
  await page.goto("/aaj");
  await expect(page.getByRole("heading", { name: "Aaj ka munafa", exact: true })).toBeVisible();
  await expect(page.getByText("Aaj abhi koi entry nahi")).toBeVisible();
  await expect(page.getByText(/Kal se/)).toHaveCount(0);
  await expect(page.getByText("−1,080", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "School fees" })).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.screenshot({ path: testInfo.outputPath("home-empty.png"), fullPage: true });
});

test("Home shows today's numbers and a correction in words", async ({ page }, testInfo) => {
  await saveNormalDay(page);
  await page.goto("/aaj");
  await expect(page.getByText("₹920", { exact: true }).first()).toBeVisible();
  // Yesterday's profit is ₹1,310 in the seed data.
  await expect(page.getByText("Kal se ₹390 kam")).toBeVisible();

  // Correct tel from 110 to 150 in the ledger.
  await page.goto("/ledger/00000000-0000-0000-0000-000000000001");
  await page.getByRole("button", { name: /Badlo: Tel/ }).click();
  await page.getByLabel("Rakam (₹)").fill("150");
  await page.getByRole("button", { name: "Save karo" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.goto("/aaj");
  const tel = page.getByRole("listitem").filter({ hasText: "Tel" });
  await expect(tel).toContainText("badla gaya");
  await expect(tel).toContainText("−₹150");
  await expect(page.getByText("Kal se ₹430 kam")).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.screenshot({ path: testInfo.outputPath("home.png") });
  await page.screenshot({ path: testInfo.outputPath("home-full.png"), fullPage: true });
});

test("Home header: the cart beside the profit, and Suno reads it in Hindi", async ({ page }, testInfo) => {
  await recordSpeech(page);
  const spoken = () => page.evaluate(() => (window as unknown as { __spoken: { text: string; lang: string }[] }).__spoken);
  const suno = page.getByRole("button", { name: "Suno" });

  await page.goto("/aaj");
  await suno.click();
  await expect.poll(spoken).toEqual([{ text: "आज अभी कोई एंट्री नहीं", lang: "hi-IN" }]);

  await saveNormalDay(page);
  await page.goto("/aaj");
  await suno.click();
  await expect.poll(spoken).toEqual([{ text: "आज का मुनाफ़ा 920 रुपये", lang: "hi-IN" }]);
  await expect(suno).toHaveCSS("min-height", "52px");

  /** The profit on one line, left of the cart, with Suno under it. */
  const checkLayout = async (amount: string, cartWidth: number) => {
    const cart = page.locator('img[src*="thela-on-green"]');
    await expect(cart).toBeVisible();
    await expect.poll(() => cart.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    const c = (await cart.boundingBox())!;
    const range = await page.locator(".munafa-profit").evaluate((el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      const { right, bottom } = r.getBoundingClientRect();
      return { right, bottom, text: el.textContent };
    });
    expect(range.text).toBe(amount);
    expect(c.width).toBeCloseTo(cartWidth, 0);
    expect(range.right).toBeLessThanOrEqual(c.x);
    expect((await suno.boundingBox())!.y).toBeGreaterThanOrEqual(range.bottom - 12);
    await expectNoSidewaysScroll(page);
  };
  await checkLayout("₹920", 150);

  // A very big day: profit becomes 1,25,000.
  const entries = [{ type: "sale", item: null, quantity: null, unit: null, amount: 124080, counterparty: null, paid_by: null }];
  const res = await page.request.post("/api/voice", {
    multipart: { vendor_id: "00000000-0000-0000-0000-000000000001", channel: "web_demo", confirm: "true", transcript: "x", entries: JSON.stringify(entries) },
  });
  expect(res.ok()).toBe(true);
  await page.goto("/aaj");
  await checkLayout("₹1,25,000", 120);

  // Far past the ₹15,000 goal: the bar is full, never wider than its track.
  const bar = page.getByRole("progressbar", { name: "School fees" });
  await expect(bar).toHaveAttribute("aria-valuenow", "100");
  const widths = await bar.evaluate((el) => [el.getBoundingClientRect().width, el.firstElementChild!.getBoundingClientRect().width]);
  expect(widths[1]).toBeCloseTo(widths[0], 0);
  await page.screenshot({ path: testInfo.outputPath("home-big.png") });
});

test("bottom bar: sizes, tabs and the active tab", async ({ page }, testInfo) => {
  await page.goto("/aaj");
  const box = await bar(page).boundingBox();
  const view = page.viewportSize()!;
  expect(box!.height).toBeCloseTo(81, 0); // 80px and its top line
  expect(box!.y + box!.height).toBeCloseTo(view.height, 0);
  const mic = await bolo(page).locator("span").first().boundingBox();
  expect(mic).toMatchObject({ width: 60, height: 60 });
  expect(mic!.x + 30).toBeCloseTo(view.width / 2, 0);

  // The mic is the only filled gold circle.
  const gold = await page.evaluate(
    () => [...document.querySelectorAll("*")].filter((e) => getComputedStyle(e).backgroundColor === "rgb(255, 179, 49)").length,
  );
  expect(gold).toBe(1);

  for (const name of ["Khata", "Samjho", "Profile", "Aaj"]) {
    const tab = bar(page).getByRole("link", { name });
    await tab.click();
    await expect(tab).toHaveAttribute("aria-current", "page");
    await expect(tab).toHaveCSS("color", "rgb(0, 76, 57)");
    await expect(bar(page).locator("[aria-current]")).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name === "Aaj" ? "Aaj ka munafa" : name);
    await expectNoSidewaysScroll(page);
    if (name === "Khata") {
      const button = page.getByRole("link", { name: "Poora khata dekhein" });
      await expect(button).toHaveCSS("min-height", "52px");
      await expect(button).toHaveCSS("border-radius", "12px");
      await button.hover();
      await page.mouse.down();
      await expect(button).toHaveCSS("background-color", "rgb(0, 57, 43)");
      await page.mouse.move(0, 0);
      await page.mouse.up();
      await page.screenshot({ path: testInfo.outputPath("khata.png") });
    }
  }
});

test("Bolo records from any tab, saves, and Home updates", async ({ page }, testInfo) => {
  await fakeMic(page);
  await stubStepA(page, NORMAL_DAY);
  await page.goto("/aaj");
  await expect(page.getByText("Aaj abhi koi entry nahi")).toBeVisible();

  await bolo(page).click();
  await expect(page).toHaveURL(/\/bolo$/);
  await expect(page.getByRole("timer", { name: "Recording" })).toBeVisible();
  await expect(bolo(page)).toHaveAccessibleName("Rokein");
  // One mic only: the chat's own is not there.
  await expect(page.getByRole("button", { name: /^Voice note/ })).toHaveCount(0);
  await page.waitForTimeout(1300);
  await page.screenshot({ path: testInfo.outputPath("bolo-recording.png") });
  await bolo(page).click();

  await expect(page.getByText("Maine yeh samjha:")).toBeVisible();
  await expect(bolo(page)).toHaveAccessibleName("Bolo");
  await page.getByRole("button", { name: "Sahi hai", exact: true }).click();
  await expect(page.getByText("✓ Khata mein likh diya")).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.screenshot({ path: testInfo.outputPath("bolo-saved.png") });

  // Home was opened before the save; it must not show the old day.
  await bar(page).getByRole("link", { name: "Aaj" }).click();
  await expect(page.getByText("Kal se ₹390 kam")).toBeVisible();
  await expect(page.getByText("Aaj abhi koi entry nahi")).toHaveCount(0);
});

test("leaving Bolo stops the recording; opening /bolo directly never starts one", async ({ page }) => {
  await fakeMic(page);
  await page.goto("/bolo");
  await expect(page.getByText("Namaste Raju! Aaj ka hisaab bhejiye.")).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByRole("timer")).toHaveCount(0);

  await bolo(page).click();
  await expect(page.getByRole("timer")).toBeVisible();
  await bar(page).getByRole("link", { name: "Samjho" }).click();
  await expect(page.getByRole("heading", { name: "Samjho" })).toBeVisible();
  await expect(bolo(page)).toHaveAccessibleName("Bolo");

  // Coming back with Bolo records again.
  await bolo(page).click();
  await expect(page.getByRole("timer")).toBeVisible();
});

test("a blocked mic on Bolo gets a friendly message and typing works", async ({ page }) => {
  await fakeMic(page, { blocked: true });
  await stubStepA(page, NORMAL_DAY);
  await page.goto("/aaj");
  await bolo(page).click();
  await expect(page.getByText(/Mic ki ijaazat nahi mili/)).toBeVisible();
  await page.getByRole("textbox", { name: "Message" }).fill("bikri 1400");
  await page.getByRole("button", { name: "Bhejo" }).click();
  await expect(page.getByText("Maine yeh samjha:")).toBeVisible();
});

test("at double text size, everything scrolls clear of the bottom bar", async ({ page }, testInfo) => {
  await saveNormalDay(page);
  await page.goto("/aaj");
  await page.addStyleTag({ content: "html { font-size: 32px }" });
  await expect(page.getByText("Kal se ₹390 kam")).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const last = await page.getByText("Is mahine ka munafa").boundingBox();
  const mic = await bolo(page).locator("span").first().boundingBox();
  expect(last!.y + last!.height).toBeLessThanOrEqual(mic!.y);
  // Tab labels stay inside the bar and don't touch.
  const boxes = await Promise.all((await bar(page).locator(".bar-label").all()).map((l) => l.boundingBox()));
  boxes.forEach((b, i) => {
    expect(b!.y + b!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
    if (i > 0) expect(b!.x).toBeGreaterThan(boxes[i - 1]!.x + boxes[i - 1]!.width);
  });
  await page.screenshot({ path: testInfo.outputPath("home-large-text-end.png") });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: testInfo.outputPath("home-large-text.png") });
});

test("the app can be installed", async ({ page, request }) => {
  await page.goto("/aaj");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  const manifest = await (await request.get(href!)).json();
  expect(manifest).toMatchObject({ name: "Munafa", display: "standalone", theme_color: "#004C39", start_url: "/aaj" });
  for (const icon of manifest.icons) expect((await request.get(icon.src)).ok(), icon.src).toBe(true);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#004C39");
  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute("content", /viewport-fit=cover/);
  const apple = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href");
  expect((await request.get(apple!)).ok()).toBe(true);

  // Both weights of DM Sans load from the brand folder's files.
  const loaded = () =>
    page.evaluate(() => [...document.fonts].filter((f) => f.family.includes("DM Sans") && f.status === "loaded").map((f) => f.weight).sort());
  await expect.poll(loaded).toEqual(["400", "700"]);

  // Chrome's own check: no reasons against installing.
  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
  expect(installabilityErrors.map((e) => e.errorId).filter((id) => id !== "in-incognito")).toEqual([]);
});
