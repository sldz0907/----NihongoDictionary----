const assert = require("node:assert/strict");
const {
  getBaseUrl,
  launchBrowser,
  createSuite,
  assertNoHorizontalOverflow,
  drawStrokes,
  STROKE_MOUNTAIN,
  STROKE_SUN,
} = require("./helpers.cjs");

(async () => {
  const baseURL = getBaseUrl();
  const suite = createSuite("kanji-draw");
  const browser = await launchBrowser();
  const errors = [];

  try {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(25_000);

    await suite.run(
      "TC-KANJI-01",
      "Mở modal Vẽ Kanji từ tab Từ vựng và xác nhận canvas hoạt động",
      async () => {
        await page.goto("/dictionary");
        await page.getByRole("button", { name: "Vẽ Kanji", exact: true }).click();
        const modal = page.getByRole("dialog");
        const pad = modal.getByLabel("Bảng vẽ Kanji");
        assert.equal(await pad.evaluate((el) => el.tagName), "CANVAS");
      },
    );

    await suite.run(
      "TC-KANJI-02",
      "Nhận dạng chữ 山 và 日 (kể cả khi vẽ ngược thứ tự nét)",
      async () => {
        const modal = page.getByRole("dialog");
        const pad = modal.getByLabel("Bảng vẽ Kanji");

        await drawStrokes(page, pad, STROKE_MOUNTAIN);
        await modal.getByRole("button", { name: "山", exact: true }).waitFor();

        await modal.getByRole("button", { name: "Xóa bảng", exact: true }).click();
        await modal.getByText("0 nét", { exact: true }).waitFor();

        await drawStrokes(
          page,
          pad,
          STROKE_SUN.toReversed().map((s) => s.toReversed()),
        );
        const day = modal.getByRole("button", { name: "日", exact: true });
        await day.waitFor();
        await day.click();
        await modal.locator(".kanji-word-item").first().waitFor();
      },
    );

    await suite.run(
      "TC-KANJI-03",
      "Undo (Xóa nét cuối), Redo (Làm lại nét) và Clear (Xóa bảng) hủy gợi ý cũ",
      async () => {
        const modal = page.getByRole("dialog");
        await modal.getByRole("button", { name: "Xóa nét cuối", exact: true }).click();
        await modal.getByText("3 nét", { exact: true }).waitFor();
        await modal.getByRole("button", { name: "Làm lại nét", exact: true }).click();
        await modal.getByText("4 nét", { exact: true }).waitFor();
        await modal.getByRole("button", { name: "Xóa bảng", exact: true }).click();
        await modal.getByText("0 nét", { exact: true }).waitFor();
        await page.waitForTimeout(600);
        assert.equal(await modal.locator(".candidate-list button").count(), 0);
        assert.equal(await modal.locator(".kanji-word-item").count(), 0);
      },
    );

    await suite.run(
      "TC-KANJI-04",
      "Bấm từ gợi ý mở /words/:id và nút Tra chữ 日 điền từ khóa vào ô tra từ",
      async () => {
        const modal = page.getByRole("dialog");
        const pad = modal.getByLabel("Bảng vẽ Kanji");
        await drawStrokes(page, pad, STROKE_SUN);
        await modal.getByRole("button", { name: "日", exact: true }).click();
        await modal.locator(".kanji-word-item").first().waitFor();
        await modal.locator(".kanji-word-item").first().click();
        assert.match(page.url(), /\/words\//);

        await page.goto("/dictionary");
        await page.getByRole("button", { name: "Vẽ Kanji", exact: true }).click();
        await drawStrokes(page, pad, STROKE_SUN);
        await modal.getByRole("button", { name: "日", exact: true }).click();
        await modal.getByRole("button", { name: "Tra chữ 日", exact: true }).click();
        assert.equal(await page.getByLabel("Từ cần tra", { exact: true }).inputValue(), "日");
      },
    );

    await suite.run(
      "TC-KANJI-05",
      "Lỗi tải mô hình ONNX hiển thị cảnh báo và nút Thử lại nhận dạng hoạt động",
      async () => {
        const failCtx = await browser.newContext({ baseURL });
        const fp = await failCtx.newPage();
        await failCtx.route("**/kanji-model/char_classifier.onnx", (r) => r.abort());
        await fp.goto("/dictionary");
        await fp.getByRole("button", { name: "Vẽ Kanji", exact: true }).click();
        const fm = fp.getByRole("dialog");
        await drawStrokes(fp, fm.getByLabel("Bảng vẽ Kanji"), STROKE_MOUNTAIN);
        await fm.getByRole("alert").waitFor();
        await failCtx.unroute("**/kanji-model/char_classifier.onnx");
        await fm.getByRole("button", { name: "Thử lại nhận dạng", exact: true }).click();
        await fm.getByRole("button", { name: "山", exact: true }).waitFor();
        await failCtx.close();
      },
    );

    await suite.run(
      "TC-KANJI-06",
      "Vẽ bằng cảm ứng (touch) trên mobile 390px không cuộn trang và không tràn ngang",
      async () => {
        const mobileCtx = await browser.newContext({
          baseURL,
          viewport: { width: 390, height: 844 },
          isMobile: true,
          hasTouch: true,
        });
        const tp = await mobileCtx.newPage();
        tp.on("pageerror", (e) => errors.push(e.message));
        await tp.goto("/dictionary");
        await tp.getByRole("button", { name: "Vẽ Kanji", exact: true }).click();
        const modal = tp.getByRole("dialog");
        const yBefore = await tp.evaluate(() => window.scrollY);
        await drawStrokes(tp, modal.getByLabel("Bảng vẽ Kanji"), STROKE_MOUNTAIN, true);
        assert.equal(await tp.evaluate(() => window.scrollY), yBefore);
        await modal.getByRole("button", { name: "山", exact: true }).waitFor();
        await assertNoHorizontalOverflow(tp, "kanji-modal (390px)");
        await mobileCtx.close();
      },
    );

    await context.close();
  } finally {
    await browser.close();
    suite.finish(errors);
  }
})();
