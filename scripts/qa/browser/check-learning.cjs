const { chromium } = require(process.env.KOTOBA_PLAYWRIGHT || "playwright");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const out =
  process.env.KOTOBA_QA_DIR ||
  fs.mkdtempSync(path.join(os.tmpdir(), "kotoba-study-"));
fs.mkdirSync(out, { recursive: true });
let activePage, activeBrowser;
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.KOTOBA_BROWSER,
    headless: true,
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    recordVideo: { dir: out, size: { width: 1280, height: 900 } },
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  activePage = page;
  activeBrowser = browser;
  page.setDefaultTimeout(15000);
  const root = new URL(process.env.KOTOBA_TEST_URL || "http://localhost:5176")
    .origin;
  async function auth() {
    const result = await page.evaluate(async () => {
      const { requestToken } = await (await fetch("/api/v1/auth/csrf")).json();
      const login = await fetch("/api/v1/auth/google", {
        method: "POST",
        headers: {
          "X-CSRF-TOKEN": requestToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          credential: "valid-test:browser-" + Date.now(),
        }),
      });
      return { status: login.status, body: await login.text() };
    });
    assert.equal(
      result.status,
      200,
      `Run this check against the isolated Kotoba.BrowserHost fixture. ${result.body}`,
    );
  }
  await page.goto(root);
  await auth();
  await page.goto(root + "/decks");
  await page.getByRole("button", { name: "Tạo bộ thẻ", exact: true }).click();
  await page.getByLabel("Tên bộ thẻ", { exact: true }).fill("Từ vựng kiểm thử");
  await page.getByRole("button", { name: "Lưu", exact: true }).click();
  await page.getByRole("button", { name: "Thêm thẻ", exact: true }).waitFor();
  await page.getByRole("button", { name: "Thêm thẻ", exact: true }).click();
  await page.getByLabel("Mặt trước ·").fill("学校");
  await page.getByLabel("Cách đọc / cấu trúc", { exact: true }).fill("がっこう");
  await page.getByLabel("Mặt sau ·").fill("school · trường học");
  await page.getByRole("button", { name: "Lưu", exact: true }).click();
  await page
    .getByRole("button", { name: "Mặt trước, bấm để lật thẻ", exact: true })
    .waitFor();
  await page.reload();
  await page
    .getByRole("button", { name: "Mặt trước, bấm để lật thẻ", exact: true })
    .click();
  await page.getByText("school · trường học", { exact: true }).waitFor();
  await page.screenshot({ path: out + "/deck-desktop.png", fullPage: true });
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Xuất CSV", exact: true }).click();
  const download = await downloadPromise;
  await download.saveAs(out + "/cards-export.csv");
  await page
    .locator("input[type=file]")
    .setInputFiles(out + "/cards-export.csv");
  await page
    .getByText("Đã nhập 0 thẻ; bỏ qua 1 thẻ trùng.", { exact: true })
    .waitFor();
  await page.getByRole("button", { name: /Ôn bộ này/ }).click();
  await page
    .getByRole("button", { name: "Mặt trước, bấm để lật thẻ", exact: true })
    .waitFor();
  assert(
    await page.getByRole("button", { name: "Tốt", exact: true }).isDisabled(),
  );
  await page
    .getByRole("button", { name: "Mặt trước, bấm để lật thẻ", exact: true })
    .click();
  await page.screenshot({ path: out + "/review-desktop.png", fullPage: true });
  assert.deepEqual(await page.locator(".grade-grid button").allTextContents(), [
    "Lặp lại",
    "Khó",
    "Tốt",
    "Dễ",
  ]);
  assert.equal(
    await page.getByRole("heading", { name: "Lịch sử ôn gần đây" }).count(),
    0,
  );
  for (const rating of ["Lặp lại", "Khó", "Tốt"]) {
    await page.getByRole("button", { name: rating, exact: true }).click();
    await page
      .getByRole("button", { name: "Mặt trước, bấm để lật thẻ", exact: true })
      .click();
  }
  await page.keyboard.press("3");
  await page.getByRole("heading", { name: "Đã hoàn thành lượt ôn" }).waitFor();
  const stats = await page.evaluate(() =>
    fetch("/api/v1/learning/stats").then((r) => r.json()),
  );
  assert.equal(stats.reviewedToday, 4);
  assert.equal(stats.due, 0);
  assert.equal(
    await page.getByRole("button", { name: "Nhắc học", exact: true }).count(),
    0,
  );
  await page.goto(root + "/reminders");
  await page.getByRole("heading", { name: "Chức năng chưa có trong bản hiện tại" }).waitFor();
  // Real dictionary source -> editable preview -> persisted deck card.
  await page.goto(root + "/dictionary?q=尋ねる&direction=ja");
  await page.getByText("尋ねる", { exact: true }).first().click();
  await page
    .getByRole("button", { name: /Xem trước thẻ/ })
    .first()
    .click();
  await page
    .getByRole("button", { name: "Lưu vào bộ thẻ", exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "Lưu vào bộ thẻ", exact: true })
    .click();
  await page.getByText(/Đã lưu thẻ vào bộ của bạn/).waitFor();
  await page.getByRole("button", { name: "Hoàn tất", exact: true }).click();
  const after = await page.evaluate(() =>
    fetch("/api/v1/learning/stats").then((r) => r.json()),
  );
  assert.equal(after.cards, 2);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(root + "/decks");
  await page
    .getByRole("button", { name: "Mở bộ thẻ", exact: true })
    .first()
    .click();
  await page
    .getByRole("button", { name: "Mặt trước, bấm để lật thẻ", exact: true })
    .first()
    .waitFor();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  await page.screenshot({ path: out + "/deck-mobile.png", fullPage: true });
  assert.deepEqual(errors, []);
  fs.writeFileSync(
    out + "/browser-study.json",
    JSON.stringify(
      {
        passed: true,
        stats: after,
        errors,
      },
      null,
      2,
    ),
  );
  await context.close();
  await browser.close();
  console.log("Learning browser flows passed");
})().catch(async (e) => {
  console.error(e);
  if (activePage) {
    console.error((await activePage.locator("body").innerText()).slice(-6000));
    await activePage.screenshot({ path: out + "/failure.png", fullPage: true });
  }
  await activeBrowser?.close();
  process.exit(1);
});
