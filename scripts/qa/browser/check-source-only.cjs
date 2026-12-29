const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { chromium } = require(process.env.KOTOBA_PLAYWRIGHT || "playwright");
const out =
  process.env.KOTOBA_QA_DIR ||
  fs.mkdtempSync(path.join(os.tmpdir(), "kotoba-source-only-"));
fs.mkdirSync(out, { recursive: true });
const mountain = [
  [
    [0.49, 0.18],
    [0.48, 0.76],
  ],
  [
    [0.22, 0.39],
    [0.2, 0.78],
    [0.79, 0.75],
  ],
  [
    [0.8, 0.35],
    [0.79, 0.8],
  ],
];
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
async function draw(page, pad, strokes, touch = false) {
  const box = await pad.boundingBox();
  const cdp = touch ? await page.context().newCDPSession(page) : null;
  for (const [first, ...points] of strokes) {
    const xy = (p) => ({
      x: box.x + p[0] * box.width,
      y: box.y + p[1] * box.height,
    });
    if (touch) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ ...xy(first), id: 1 }],
      });
      for (const p of points)
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ ...xy(p), id: 1 }],
        });
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    } else {
      const start = xy(first);
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      for (const p of points) {
        const next = xy(p);
        await page.mouse.move(next.x, next.y, { steps: 8 });
      }
      await page.mouse.up();
    }
  }
  if (cdp) await cdp.detach();
}
(async () => {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.KOTOBA_BROWSER
      ? { executablePath: process.env.KOTOBA_BROWSER }
      : {}),
  });
  const checks = [];
  try {
    const context = await browser.newContext({
      baseURL: process.env.KOTOBA_TEST_URL || "http://localhost:5174",
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(25000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    async function getApi(endpoint) {
      const path = `/api/v1/${endpoint}`;
      const response = await context.request.get(path);
      assert.ok(response.ok(), `${path}: HTTP ${response.status()}`);
      return response.json();
    }
    function searchApi(q, direction) {
      return getApi(`entries?${new URLSearchParams({ q, direction })}`);
    }
    function word(headword) {
      return page.locator(".word-open").filter({
        has: page.locator(".japanese", {
          hasText: new RegExp(`^${headword}$`),
        }),
      });
    }
    await page.goto("/dictionary?q=nihon&direction=ja&source=legacy");
    await word("日本").first().click();
    await page.getByRole("heading", { name: "日本", exact: true }).waitFor();
    assert(!new URL(page.url()).searchParams.has("source"));
    const japanUrl = page.url();
    const japanId = new URL(japanUrl).pathname.split("/").at(-1);
    const japan = await getApi(`entries/${japanId}`);
    assert.equal(japan.senses.length, 1);
    const japanSense = japan.senses[0];
    assert.ok(japanSense.glossesEn.some(({ text }) => text === "Japan"));
    const japanGloss = [
      ...new Set(japanSense.glossesVi.map(({ text }) => text)),
    ].join("; ");
    const displayGloss = japanGloss || "Chưa có bản dịch tiếng Việt";
    const senseHeading = page.locator(".db-sense").getByRole("heading");
    assert.equal(await senseHeading.innerText(), displayGloss);
    assert.equal(await page.getByText("Nguồn dữ liệu", { exact: true }).count(), 0);
    const meanings = await page.getByRole("region", { name: "Nghĩa và ví dụ" }).boundingBox();
    const kanji = await page.getByRole("complementary", { name: "Chữ Hán" }).boundingBox();
    assert.ok(kanji.x >= meanings.x + meanings.width - 1 && kanji.y === meanings.y);
    await page
      .getByRole("button", { name: "Xem trước thẻ cho nghĩa này" })
      .first()
      .click();
    const preview = page.getByRole("dialog");
    await preview
      .getByRole("button", { name: "Mặt trước, bấm để lật thẻ", exact: true })
      .click();
    await preview.getByText(displayGloss, { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await page
      .getByRole("button", { name: "Xem chữ Hán 日", exact: true })
      .click();
    await page.getByRole("heading", { name: "日", exact: true }).waitFor();
    await page.getByText("Số nét · 4", { exact: true }).waitFor();
    await page.reload();
    await page.getByRole("heading", { name: "日", exact: true }).waitFor();
    await page.getByRole("button", { name: "← Quay lại mục từ" }).click();
    await page.getByRole("heading", { name: "日本", exact: true }).waitFor();
    await page.getByRole("button", { name: "← Quay lại kết quả" }).click();
    assert.equal(await page.getByLabel("Từ cần tra").inputValue(), "nihon");
    await page.reload();
    await page.locator(".history-item").filter({ hasText: "日本" }).waitFor();
    assert.equal(
      await page.locator(".history-item").filter({ hasText: "日本" }).count(),
      1,
    );
    await page.locator(".history-item").filter({ hasText: "日本" }).click();
    await page.getByRole("heading", { name: "日本", exact: true }).waitFor();
    await page.getByRole("button", { name: "← Quay lại kết quả" }).click();
    await page.getByLabel("Xóa 日本 khỏi lịch sử", { exact: true }).click();
    await page.reload();
    assert.equal(
      await page.locator(".history-item").filter({ hasText: "日本" }).count(),
      0,
    );
    checks.push(
      `romaji, ${japanGloss ? "Vietnamese gloss" : "missing Vietnamese gloss"} and linked preview, Kanji and return query, history reload/dedup/remove`,
    );
    const input = page.getByLabel("Từ cần tra");
    for (const q of ["にほん", "ニホン"]) {
      await input.fill(q);
      await page
        .locator(".word-open .japanese")
        .filter({ hasText: /^日本$/ })
        .first()
        .waitFor();
    }
    await input.fill("尋ねる");
    await page
      .locator(".word-open .japanese")
      .filter({ hasText: /^尋ねる$/ })
      .first()
      .click();
    await page.getByRole("heading", { name: "尋ねる", exact: true }).waitFor();
    assert.equal(await page.locator(".db-sense").count(), 2);
    const askId = new URL(page.url()).pathname.split("/").at(-1);
    const ask = await getApi(`entries/${askId}`);
    const example = ask.senses.flatMap(({ examples }) => examples)[0];
    assert.ok(example?.japanese && example.english);
    const exampleBox = page
      .locator(".example-box")
      .filter({ hasText: example.japanese })
      .first();
    await exampleBox.getByText(example.japanese, { exact: true }).waitFor();
    if (example.vietnamese) {
      await exampleBox.getByText(example.vietnamese, { exact: true }).waitFor();
    } else {
      assert.equal(await exampleBox.locator(".db-example-translation").count(), 0);
    }
    checks.push("Hiragana/Katakana, polysemy, real JMdict examples");
    await page.goto("/dictionary?q=うっかり&direction=ja");
    await page.locator(".word-open").first().click();
    await page
      .getByRole("heading", { name: "うっかり", exact: true })
      .waitFor();
    assert.equal(
      await page
        .getByRole("heading", { name: "Chữ Hán", exact: true })
        .count(),
      0,
    );
    await page.goto("/dictionary");
    await page
      .getByRole("button", { name: "Việt sang Nhật", exact: true })
      .click();
    const { items: eatEntries } = await searchApi("食べる", "ja-vi");
    const eat = eatEntries.find(({ headword }) => headword === "食べる");
    await input.fill("Ăn");
    if (eat || process.env.KOTOBA_QA_EXPECT_VI === "1") {
      assert.equal(
        eat?.summaryVi,
        "ăn",
        "The full corpus should expose the published 食べる gloss",
      );
      await word("食べる").first().waitFor();
      assert.equal(
        await page.locator(".word-open .japanese").first().innerText(),
        "食べる",
      );
      assert.equal(await word("緑").count(), 0);
      checks.push(
        "Vietnamese lookup ranks the published 食べる gloss first and excludes 緑",
      );
    } else {
      assert.deepEqual((await searchApi("Ăn", "vi-ja")).items, []);
      await page
        .getByRole("heading", { name: "Chưa tìm thấy nghĩa tiếng Việt này" })
        .waitFor();
      checks.push(
        "JMdict-only fixture reports the missing Vietnamese gloss for Ăn",
      );
    }
    await input.fill("zzkotoba-no-such-glosszz");
    await page
      .getByRole("heading", { name: "Chưa tìm thấy nghĩa tiếng Việt này" })
      .waitFor();
    await page
      .getByRole("button", { name: "Nhật sang Việt", exact: true })
      .click();
    await input.fill("khong-co-tu-zzzz");
    await page.getByRole("heading", { name: "Chưa tìm thấy từ này" }).waitFor();
    await page.getByRole("button", { name: "Vẽ Kanji", exact: true }).click();
    let modal = page.getByRole("dialog");
    let pad = modal.getByLabel("Bảng vẽ Kanji");
    await draw(page, pad, mountain);
    await modal.getByRole("button", { name: "山", exact: true }).waitFor();
    await modal
      .getByRole("button", { name: "Xóa nét cuối", exact: true })
      .click();
    await modal.getByText("2 nét", { exact: true }).waitFor();
    await modal.getByRole("button", { name: "Xóa bảng", exact: true }).click();
    await modal.getByText("0 nét", { exact: true }).waitFor();
    assert.equal(await modal.locator(".candidate-list button").count(), 0);
    await draw(page, pad, sun);
    await modal.getByRole("button", { name: "日", exact: true }).click();
    await modal
      .getByRole("button", { name: "Tra chữ 日", exact: true })
      .click();
    assert.equal(await input.inputValue(), "日");
    await page
      .locator(".word-open .japanese")
      .filter({ hasText: /^日$/ })
      .first()
      .click();
    await page.getByRole("heading", { name: "日", exact: true }).waitFor();
    checks.push(
      "mouse strokes -> different real candidates -> dictionary -> detail; undo/clear",
    );
    await page.goto("/login");
    assert.equal(
      await page.getByText("Dùng tài khoản mẫu", { exact: true }).count(),
      0,
    );
    await page.goto("/dictionary");
    await page.route("**/api/v1/entries?**", (r) =>
      r.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ title: "Temporary database failure" }),
      }),
    );
    await input.fill("日本");
    await page.getByRole("alert").waitFor();
    await page.unroute("**/api/v1/entries?**");
    await page.getByRole("button", { name: "Thử lại", exact: true }).click();
    await page
      .locator(".word-open .japanese")
      .filter({ hasText: /^日本$/ })
      .first()
      .waitFor();
    checks.push(
      "empty Vietnamese/Japanese results, real login only, dictionary service failure and retry",
    );
    await page.screenshot({
      path: path.join(out, "dictionary-desktop.png"),
      fullPage: true,
    });
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(japanUrl);
      await page.getByRole("heading", { name: "日本", exact: true }).waitFor();
      await page.screenshot({
        path: path.join(out, `detail-${width}.png`),
        fullPage: true,
      });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        `Detail overflow at ${width}`,
      );
    }
    await page.screenshot({
      path: path.join(out, "detail-mobile.png"),
      fullPage: true,
    });
    const mobile = await browser.newContext({
      baseURL: process.env.KOTOBA_TEST_URL || "http://localhost:5174",
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const touch = await mobile.newPage();
    touch.setDefaultTimeout(25000);
    touch.on("pageerror", (e) => errors.push(e.message));
    await touch.goto("/dictionary");
    await touch.getByRole("button", { name: "Vẽ Kanji", exact: true }).click();
    modal = touch.getByRole("dialog");
    pad = modal.getByLabel("Bảng vẽ Kanji");
    const y = await touch.evaluate(() => scrollY);
    await draw(touch, pad, mountain, true);
    assert.equal(await touch.evaluate(() => scrollY), y);
    await modal.getByText("3 nét", { exact: true }).waitFor();
    await modal.getByRole("button", { name: "山", exact: true }).waitFor();
    await touch.screenshot({
      path: path.join(out, "kanji-touch.png"),
      fullPage: true,
    });
    await modal.getByRole("button", { name: "山", exact: true }).click();
    await modal
      .getByRole("button", { name: "Tra chữ 山", exact: true })
      .click();
    assert.equal(await touch.getByLabel("Từ cần tra").inputValue(), "山");
    await touch.getByRole("button", { name: "Lịch sử", exact: true }).click();
    assert.ok(
      await touch.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    checks.push(
      "360/390 responsive; emulated real touch events do not scroll drawing surface",
    );
    await mobile.close();
    // Force actual template download to fail, then verify a retry fetches the real file.
    const failure = await browser.newContext({
      baseURL: process.env.KOTOBA_TEST_URL || "http://localhost:5174",
    });
    const fp = await failure.newPage();
    await failure.route("**/kanji-model/char_classifier.onnx", (r) => r.abort());
    await fp.goto("/dictionary");
    await fp.getByRole("button", { name: "Vẽ Kanji", exact: true }).click();
    const fm = fp.getByRole("dialog");
    await draw(fp, fm.getByLabel("Bảng vẽ Kanji"), mountain);
    await fm.getByRole("alert").waitFor();
    await failure.unroute("**/kanji-model/char_classifier.onnx");
    await fm
      .getByRole("button", { name: "Thử lại nhận dạng", exact: true })
      .click();
    await fm.getByRole("button", { name: "山", exact: true }).waitFor();
    await failure.close();
    checks.push("template network failure and real-data retry");
    assert.deepEqual(errors, []);
    fs.writeFileSync(
      path.join(out, "browser-checks.json"),
      JSON.stringify(
        {
          passed: true,
          checks,
          note: "Touch is browser emulation, not a study with human participants.",
        },
        null,
        2,
      ),
    );
    console.log("PASS:", checks.join("\n"));
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
