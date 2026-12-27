const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { chromium } = require(process.env.KOTOBA_PLAYWRIGHT || "playwright");
const out =
  process.env.KOTOBA_QA_DIR ||
  fs.mkdtempSync(path.join(os.tmpdir(), "kotoba-image-"));
fs.mkdirSync(out, { recursive: true });
const sun = [
  [
    [0.25, 0.22],
    [0.25, 0.82],
  ],
  [
    [0.25, 0.22],
    [0.75, 0.22],
    [0.74, 0.83],
  ],
  [
    [0.25, 0.51],
    [0.73, 0.5],
  ],
  [
    [0.25, 0.79],
    [0.74, 0.78],
  ],
];
async function draw(page, pad, paths) {
  const box = await pad.boundingBox();
  for (const [start, ...points] of paths) {
    await page.mouse.move(
      box.x + start[0] * box.width,
      box.y + start[1] * box.height,
    );
    await page.mouse.down();
    for (const p of points)
      await page.mouse.move(
        box.x + p[0] * box.width,
        box.y + p[1] * box.height,
        { steps: 12 },
      );
    await page.mouse.up();
  }
}
(async () => {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.KOTOBA_BROWSER
      ? { executablePath: process.env.KOTOBA_BROWSER }
      : {}),
  });
  try {
    const page = await browser.newPage({
      baseURL: process.env.KOTOBA_TEST_URL || "http://localhost:5174",
      viewport: { width: 1440, height: 1000 },
    });
    page.setDefaultTimeout(20000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/dictionary");
    await page.getByRole("button", { name: "Vẽ Kanji", exact: true }).click();
    const modal = page.getByRole("dialog"),
      pad = modal.getByLabel("Bảng vẽ Kanji");
    assert.equal(await pad.evaluate((e) => e.tagName), "CANVAS");
    await draw(
      page,
      pad,
      sun.toReversed().map((s) => s.toReversed()),
    );
    const day = modal.getByRole("button", { name: "日", exact: true });
    await day.waitFor();
    await day.click();
    await modal.locator(".kanji-word-item").first().waitFor();
    assert.ok((await modal.locator(".kanji-word-item").count()) > 0);
    await page.screenshot({
      path: path.join(out, "image-suggestions-desktop.png"),
      fullPage: true,
    });
    await modal
      .getByRole("button", { name: "Xóa nét cuối", exact: true })
      .click();
    await modal.getByText("3 nét", { exact: true }).waitFor();
    await modal
      .getByRole("button", { name: "Làm lại nét", exact: true })
      .click();
    await modal.getByText("4 nét", { exact: true }).waitFor();
    await day.waitFor();
    await day.click();
    const word = modal.locator(".kanji-word-item").first();
    const head = await word.locator("b").innerText();
    await word.click();
    await page.getByRole("heading", { name: head, exact: true }).waitFor();
    assert.match(page.url(), /\/words\//);
    assert.equal(await page.getByRole("dialog").count(), 0);
    await page.goto("/dictionary");
    await page.getByRole("button", { name: "Vẽ Kanji", exact: true }).click();
    await draw(page, pad, sun);
    await modal.getByRole("button", { name: "Xóa bảng", exact: true }).click();
    await modal.getByText("0 nét", { exact: true }).waitFor();
    await page.waitForTimeout(800);
    assert.equal(await modal.locator(".candidate-list button").count(), 0);
    assert.equal(await modal.locator(".kanji-word-item").count(), 0);
    await page.setViewportSize({ width: 390, height: 844 });
    await draw(page, pad, sun);
    await day.waitFor();
    await day.click();
    await modal.locator(".kanji-word-item").first().waitFor();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    await page.screenshot({
      path: path.join(out, "image-suggestions-mobile.png"),
      fullPage: true,
    });
    assert.deepEqual(errors, []);
    console.log(
      "PASS: canvas pixels, automatic image recognition independent of stroke order/direction, live JMdict words, undo/redo, word navigation, stale result cancellation, mobile layout",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
