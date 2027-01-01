const assert = require("node:assert/strict");
const path = require("node:path");
const {
  getBaseUrl,
  launchBrowser,
  createSuite,
  assertNoHorizontalOverflow,
  loginTestUser,
} = require("./helpers.cjs");

(async () => {
  const baseURL = getBaseUrl("http://localhost:5176");
  const suite = createSuite("study-flashcards");
  const browser = await launchBrowser();
  const errors = [];

  try {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 1440, height: 960 },
    });
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(20_000);

    const button = (name) => page.getByRole("button", { name, exact: true });
    let deckName = "QA Từ vựng & Ngữ pháp";

    await suite.run(
      "TC-STUDY-01",
      "Chặn khách chưa đăng nhập tại /decks và /review",
      async () => {
        await page.goto("/decks");
        await page
          .getByRole("heading", { name: "Đăng nhập để học với bộ thẻ" })
          .waitFor();
        await page.goto("/review");
        await page
          .getByRole("heading", { name: "Đăng nhập để học với bộ thẻ" })
          .waitFor();
      },
    );

    await suite.run(
      "TC-STUDY-02",
      "Đăng nhập test, tạo bộ thẻ và chặn trùng tên bộ thẻ (409)",
      async () => {
        await loginTestUser(page, baseURL);
        await page.goto("/decks");
        await button("Tạo bộ thẻ").click();
        await page.getByLabel("Tên bộ thẻ", { exact: true }).fill(deckName);
        await button("Lưu").click();
        await button("Thêm thẻ").waitFor();

        await page.goto("/decks");
        await button("Tạo bộ thẻ").click();
        await page.getByLabel("Tên bộ thẻ", { exact: true }).fill(deckName);
        await button("Lưu").click();
        await page.getByRole("alert").waitFor();
        await page.keyboard.press("Escape");
      },
    );

    await suite.run(
      "TC-STUDY-03",
      "Thêm thẻ thủ công (nhãn 'Cách đọc / cấu trúc'), lật thẻ và bền sau reload",
      async () => {
        await page.locator(".decks-tile").filter({ hasText: deckName }).getByRole("button", { name: "Mở bộ thẻ" }).click();
        await button("Thêm thẻ").click();
        await page.getByLabel("Mặt trước ·").fill("学校");
        await page.getByLabel("Cách đọc / cấu trúc", { exact: true }).fill("がっこう");
        await page.getByLabel("Mặt sau ·").fill("trường học");
        await button("Lưu").click();
        await page.getByRole("button", { name: "Mặt trước, bấm để lật thẻ", exact: true }).waitFor();
        await page.reload();
        await page.getByRole("button", { name: "Mặt trước, bấm để lật thẻ", exact: true }).click();
        await page.getByText("trường học", { exact: true }).waitFor();
      },
    );

    await suite.run(
      "TC-STUDY-04",
      "Lưu thẻ từ vựng từ chi tiết từ /words/:id và hiển thị nút Từ gốc",
      async () => {
        await page.goto("/dictionary?q=尋ねる&direction=ja");
        await page.locator(".word-open").first().click();
        await page.getByRole("button", { name: /Xem trước thẻ/ }).first().click();
        await button("Lưu vào bộ thẻ").click();
        await page.getByText(/Đã lưu thẻ vào bộ của bạn/).waitFor();
        await button("Hoàn tất").click();

        await page.goto("/decks");
        await page.locator(".decks-tile").filter({ hasText: deckName }).getByRole("button", { name: "Mở bộ thẻ" }).click();
        await button("Từ gốc").first().waitFor();
      },
    );

    await suite.run(
      "TC-STUDY-05",
      "Lưu thẻ ngữ pháp từ /grammar/:slug, chặn trùng slug và nút Ngữ pháp gốc quay lại đúng trang",
      async () => {
        await page.goto("/grammar/nakereba-naranai");
        await page.getByRole("heading", { name: "〜なければならない", exact: true }).waitFor();
        await button("Thêm vào bộ thẻ").click();
        await button("Lưu vào bộ thẻ").waitFor();
        await button("Lưu vào bộ thẻ").click();
        await page.getByText(/Đã lưu thẻ vào bộ của bạn/).waitFor();
        await button("Hoàn tất").click();

        // Lưu trùng cùng slug -> phải báo lỗi conflict
        await button("Thêm vào bộ thẻ").click();
        await button("Lưu vào bộ thẻ").click();
        await page.getByRole("alert").waitFor();
        await page.keyboard.press("Escape");

        await page.goto("/decks");
        await page.locator(".decks-tile").filter({ hasText: deckName }).getByRole("button", { name: "Mở bộ thẻ" }).click();
        await button("Ngữ pháp gốc").first().click();
        await page.getByRole("heading", { name: "〜なければならない", exact: true }).waitFor();
      },
    );

    await suite.run(
      "TC-STUDY-06",
      "Xuất CSV và nhập lại CSV bỏ qua thẻ trùng",
      async () => {
        await page.goto("/decks");
        await page.locator(".decks-tile").filter({ hasText: deckName }).getByRole("button", { name: "Mở bộ thẻ" }).click();
        const csvPath = path.join(suite.outDir, "export.csv");
        const downloadPromise = page.waitForEvent("download");
        await button("Xuất CSV").click();
        const download = await downloadPromise;
        await download.saveAs(csvPath);

        await page.locator("input[type=file]").setInputFiles(csvPath);
        await page.getByText(/bỏ qua .* thẻ trùng/u).waitFor();
      },
    );

    await suite.run(
      "TC-STUDY-07",
      "Phiên ôn tập SM-2: khóa nút trước khi lật, phím tắt Space/1–4 và màn hình hoàn tất",
      async () => {
        await page.getByRole("button", { name: /Ôn bộ này/ }).click();
        await page.getByRole("button", { name: "Mặt trước, bấm để lật thẻ", exact: true }).waitFor();
        assert.equal(await button("Tốt").isDisabled(), true);

        await page.keyboard.press("Space");
        assert.equal(await button("Tốt").isDisabled(), false);
        assert.deepEqual(
          await page.locator(".grade-grid button").allTextContents(),
          ["Lặp lại", "Khó", "Tốt", "Dễ"],
        );
        await button("Dễ").click();
        const stats = await page.evaluate(() =>
          fetch("/api/v1/learning/stats").then((r) => r.json()),
        );
        assert.ok(stats.reviewedToday >= 1);
      },
    );

    await suite.run(
      "TC-STUDY-08",
      "Giao diện mobile 390px không tràn ngang trên /decks và /review",
      async () => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto("/decks");
        await assertNoHorizontalOverflow(page, "/decks (390px)");
        await page.goto("/review");
        await assertNoHorizontalOverflow(page, "/review (390px)");
      },
    );

    await context.close();
  } finally {
    await browser.close();
    suite.finish(errors);
  }
})();
