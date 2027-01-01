const assert = require("node:assert/strict");
const {
  getBaseUrl,
  launchBrowser,
  createSuite,
  assertNoHorizontalOverflow,
} = require("./helpers.cjs");

(async () => {
  const baseURL = getBaseUrl();
  const suite = createSuite("translation");
  const browser = await launchBrowser();
  const errors = [];

  try {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 1366, height: 860 },
    });
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(35_000);

    const button = (name) => page.getByRole("button", { name, exact: true });

    await suite.run(
      "TC-TRANS-01",
      "Kiểm tra ràng buộc đầu vào: rỗng, sai ngôn ngữ theo chiều dịch",
      async () => {
        await page.goto("/translate");
        assert.equal(await button("Dịch").isDisabled(), true);

        await page.getByLabel("Văn bản tiếng Nhật").fill("Xin chào các bạn");
        await button("Dịch").click();
        await page
          .getByRole("alert")
          .getByText(/Hãy nhập văn bản tiếng Nhật/)
          .waitFor();

        await button("Việt → Nhật").click();
        await page.getByLabel("Văn bản tiếng Việt").fill("こんにちは");
        await button("Dịch").click();
        await page
          .getByRole("alert")
          .getByText(/Hãy nhập văn bản tiếng Việt/)
          .waitFor();
      },
    );

    await suite.run(
      "TC-TRANS-02",
      "Chuyển chế độ Tự động / Local và lưu bền vào localStorage (kotoba.translationMode)",
      async () => {
        await button("Local").click();
        assert.equal(await button("Local").getAttribute("aria-pressed"), "true");
        assert.equal(
          await page.evaluate(() => localStorage.getItem("kotoba.translationMode")),
          "local",
        );
        await page.reload();
        assert.equal(await button("Local").getAttribute("aria-pressed"), "true");

        await button("Tự động").click();
        assert.equal(
          await page.evaluate(() => localStorage.getItem("kotoba.translationMode")),
          "auto",
        );
      },
    );

    await suite.run(
      "TC-TRANS-03",
      "Dịch Nhật → Việt câu thông thường và câu kính ngữ",
      async () => {
        await button("Nhật → Việt").click();
        await page.getByLabel("Văn bản tiếng Nhật").fill("私は毎日図書館で本を読みます。");
        await button("Dịch").click();
        const out = page.locator(".translated-text").first();
        await out.waitFor();
        assert.match(await out.innerText(), /đọc|sách|thư viện/iu);

        await page
          .getByLabel("Văn bản tiếng Nhật")
          .fill("最近の出来事を話させていただきます。");
        await button("Dịch").click();
        await out.waitFor();
        assert.ok((await out.innerText()).trim().length > 0);
      },
    );

    await suite.run(
      "TC-TRANS-04",
      "Dịch Việt → Nhật và nút Dịch từ ảnh điều hướng sang /analysis",
      async () => {
        await button("Việt → Nhật").click();
        await page.getByLabel("Văn bản tiếng Việt").fill("Hôm qua tôi đã mua sách mới.");
        await button("Dịch").click();
        const out = page.locator(".translated-text").first();
        await out.waitFor();
        assert.match(await out.innerText(), /[ぁ-んァ-ヶ一-龥]/u);

        await button("Dịch từ ảnh").click();
        await page.getByRole("heading", { name: "Phân tích ảnh tiếng Nhật" }).waitFor();
      },
    );

    await suite.run(
      "TC-TRANS-05",
      "Hiển thị thông báo lỗi rõ ràng khi AI server trả 503",
      async () => {
        await page.goto("/translate");
        await page.route("**/api/v1/language/translate", (r) =>
          r.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({ error: { message: "Dịch vụ AI đang tạm nghỉ." } }),
          }),
        );
        await page.getByLabel("Văn bản tiếng Nhật").fill("今日はいい天気です。");
        await button("Dịch").click();
        await page.getByRole("alert").getByText(/tạm nghỉ/u).waitFor();
        await page.unroute("**/api/v1/language/translate");
      },
    );

    await suite.run(
      "TC-TRANS-06",
      "Giao diện mobile 360px không tràn ngang",
      async () => {
        await page.setViewportSize({ width: 360, height: 800 });
        await page.goto("/translate");
        await assertNoHorizontalOverflow(page, "/translate (360px)");
      },
    );

    await context.close();
  } finally {
    await browser.close();
    suite.finish(errors);
  }
})();
