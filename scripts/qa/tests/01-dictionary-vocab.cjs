const assert = require("node:assert/strict");
const {
  getBaseUrl,
  launchBrowser,
  createSuite,
  assertNoHorizontalOverflow,
} = require("./helpers.cjs");

(async () => {
  const baseURL = getBaseUrl();
  const suite = createSuite("dictionary-vocab");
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

    const input = page.getByLabel("Từ cần tra", { exact: true });
    const wordCard = (headword) =>
      page.locator(".word-open").filter({
        has: page.locator(".japanese", { hasText: new RegExp(`^${headword}$`) }),
      });

    await suite.run(
      "TC-DICT-01",
      "Chỉ hiển thị 3 tab (đã bỏ Hán tự) và redirect /dictionary/kanji về /dictionary",
      async () => {
        await page.goto("/dictionary");
        const tabLabels = await page
          .getByRole("group", { name: "Loại tra cứu" })
          .locator("button")
          .allTextContents();
        assert.deepEqual(tabLabels, ["Từ vựng", "Ngữ pháp", "Dịch câu"]);

        await page.goto("/dictionary/kanji");
        await page.getByRole("heading", { name: "Tra từ điển", exact: true }).waitFor();
        await input.waitFor();
      },
    );

    await suite.run(
      "TC-DICT-02",
      "Trạng thái rỗng ban đầu cho cả hai chiều Nhật sang Việt và Việt sang Nhật",
      async () => {
        await page.goto("/dictionary");
        await page.getByText("Nhập từ tiếng Nhật để tra nghĩa.", { exact: true }).waitFor();
        await page.getByRole("button", { name: "Việt sang Nhật", exact: true }).click();
        await page
          .getByText("Nhập nghĩa tiếng Việt để tìm từ tiếng Nhật.", { exact: true })
          .waitFor();
        await page.getByRole("button", { name: "Nhật sang Việt", exact: true }).click();
      },
    );

    await suite.run(
      "TC-DICT-03",
      "Tra từ bằng romaji, Hiragana, Katakana, Kanji và điều hướng autocomplete bằng bàn phím",
      async () => {
        for (const q of ["nihon", "にほん", "ニホン", "日本"]) {
          await input.fill(q);
          await wordCard("日本").first().waitFor();
        }
        await input.focus();
        await input.fill("taber");
        const listbox = page.getByRole("listbox", { name: "Gợi ý từ vựng" });
        await listbox.waitFor();
        await input.press("ArrowDown");
        await input.press("Escape");
        assert.equal(await listbox.count(), 0);
        await page.getByRole("button", { name: "Xóa từ khóa", exact: true }).click();
        assert.equal(await input.inputValue(), "");
      },
    );

    await suite.run(
      "TC-DICT-04",
      "Tra Việt sang Nhật, trạng thái không tìm thấy và nút Mở dịch câu",
      async () => {
        await page.getByRole("button", { name: "Việt sang Nhật", exact: true }).click();
        await input.fill("Ăn");
        await wordCard("食べる").first().waitFor();

        await input.fill("zzkotoba-khong-co-nghiazz");
        await page
          .getByRole("heading", { name: "Chưa tìm thấy nghĩa tiếng Việt này" })
          .waitFor();
        await page.getByRole("button", { name: "Mở dịch câu", exact: true }).click();
        await page.getByRole("heading", { name: "Dịch câu", exact: true }).waitFor();
      },
    );

    await suite.run(
      "TC-DICT-05",
      "Trang chi tiết từ /words/:id, đa nghĩa, ví dụ, liên kết chữ Hán /kanji/:char và quay lại giữ từ khóa",
      async () => {
        await page.goto("/dictionary?q=nihon&direction=ja");
        await wordCard("日本").first().click();
        await page.getByRole("heading", { name: "日本", exact: true }).waitFor();
        await page.getByRole("button", { name: "Xem chữ Hán 日", exact: true }).click();
        await page.getByRole("heading", { name: "日", exact: true }).waitFor();
        await page.getByRole("button", { name: "← Quay lại mục từ" }).click();
        await page.getByRole("heading", { name: "日本", exact: true }).waitFor();
        await page.getByRole("button", { name: "← Quay lại kết quả" }).click();
        assert.equal(await input.inputValue(), "nihon");
      },
    );

    await suite.run(
      "TC-DICT-06",
      "Lịch sử tra từ khách: lưu, chống trùng, bền sau reload, xóa từng mục và xóa tất cả",
      async () => {
        await page.reload();
        const historyItem = page.locator(".history-item").filter({ hasText: "日本" });
        await historyItem.waitFor();
        assert.equal(await historyItem.count(), 1);
        await page.getByLabel("Xóa 日本 khỏi lịch sử", { exact: true }).click();
        await page.reload();
        assert.equal(await historyItem.count(), 0);

        await input.fill("尋ねる");
        await wordCard("尋ねる").first().click();
        await page.getByRole("heading", { name: "尋ねる", exact: true }).waitFor();
        await page.getByRole("button", { name: "← Quay lại kết quả" }).click();
        await page.getByRole("button", { name: "Xóa lịch sử", exact: true }).click();
        await page
          .getByText("Từ khóa đã tra và mục từ đã mở sẽ xuất hiện ở đây.", { exact: true })
          .waitFor();
      },
    );

    await suite.run(
      "TC-DICT-07",
      "Xử lý lỗi API 503 và nút Thử lại khôi phục kết quả bình thường",
      async () => {
        await page.route("**/api/v1/entries?**", (r) =>
          r.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({ error: { message: "Cơ sở dữ liệu tạm gián đoạn." } }),
          }),
        );
        await input.fill("日本");
        await page.getByRole("alert").waitFor();
        await page.unroute("**/api/v1/entries?**");
        await page.getByRole("button", { name: "Thử lại", exact: true }).click();
        await wordCard("日本").first().waitFor();
      },
    );

    await suite.run(
      "TC-DICT-08",
      "Giao diện mobile 360px/390px không tràn ngang và chuyển tab Kết quả/Lịch sử",
      async () => {
        for (const width of [390, 360]) {
          await page.setViewportSize({ width, height: 844 });
          await page.goto("/dictionary?q=nihon&direction=ja");
          await wordCard("日本").first().waitFor();
          await assertNoHorizontalOverflow(page, `/dictionary (${width}px)`);
          await page.getByRole("button", { name: /^Lịch sử/ }).click();
          await page.getByRole("heading", { name: "Lịch sử tra từ" }).waitFor();
          await assertNoHorizontalOverflow(page, `history (${width}px)`);
        }
      },
    );

    await context.close();
  } finally {
    await browser.close();
    suite.finish(errors);
  }
})();
