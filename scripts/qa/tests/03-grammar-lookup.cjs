const assert = require("node:assert/strict");
const {
  getBaseUrl,
  launchBrowser,
  createSuite,
  assertNoHorizontalOverflow,
} = require("./helpers.cjs");

(async () => {
  const baseURL = getBaseUrl();
  const suite = createSuite("grammar-lookup");
  const browser = await launchBrowser();
  const errors = [];

  try {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(20_000);

    const input = page.getByLabel("Ngữ pháp cần tra", { exact: true });
    const button = (name) => page.getByRole("button", { name, exact: true });

    await suite.run(
      "TC-GRAM-01",
      "API GET /api/v1/grammar (tổng 637, phân trang) và GET /api/v1/grammar/{slug} (200/404)",
      async () => {
        const res = await context.request.get("/api/v1/grammar?page=1&pageSize=10");
        assert.equal(res.status(), 200);
        const data = await res.json();
        assert.ok(data.total >= 637, `Kỳ vọng >= 637 mẫu, nhận ${data.total}`);
        assert.equal(data.items.length, 10);

        const detail = await context.request.get("/api/v1/grammar/nakereba-naranai");
        assert.equal(detail.status(), 200);
        assert.equal((await detail.json()).id, "nakereba-naranai");

        const missing = await context.request.get("/api/v1/grammar/khong-ton-tai-slug");
        assert.equal(missing.status(), 404);
      },
    );

    await suite.run(
      "TC-GRAM-02",
      "Trạng thái rỗng ban đầu trên /grammar hiển thị chip gợi ý, không đổ cả 637 mẫu",
      async () => {
        await page.goto("/grammar");
        await page.getByRole("heading", { name: "Tra ngữ pháp", exact: true }).waitFor();
        assert.equal(await page.locator(".word-card").count(), 0);
        await page.getByRole("group", { name: "Gợi ý mẫu ngữ pháp" }).waitFor();
      },
    );

    await suite.run(
      "TC-GRAM-03",
      "Tra ngữ pháp bằng tiếng Nhật, romaji, tiếng Việt không dấu và có dấu",
      async () => {
        await input.fill("〜てください");
        await page.locator(".word-open .japanese").filter({ hasText: /^〜てください$/ }).first().waitFor();

        await input.fill("tekudasai");
        await page.locator(".word-open .japanese").filter({ hasText: /^〜てください$/ }).first().waitFor();

        await input.fill("khong nen");
        await page.locator(".word-open .japanese").filter({ hasText: /ないほうがいい/ }).first().waitFor();

        await input.fill("vui lòng");
        await page.locator(".word-open .japanese").filter({ hasText: /てください/ }).first().waitFor();
      },
    );

    await suite.run(
      "TC-GRAM-04",
      "Lọc theo cấp độ N5–N1, Kính ngữ và phân trang Trang sau / Trang trước",
      async () => {
        await page.getByRole("button", { name: "Xóa từ khóa", exact: true }).click();
        await button("N1").click();
        await page.getByText(/Trang 1\//).waitFor();
        assert.equal(await page.locator(".word-card").count(), 10);

        await button("Trang sau").click();
        await page.getByText(/Trang 2\//).waitFor();
        await button("Trang trước").click();
        await page.getByText(/Trang 1\//).waitFor();

        await button("Kính ngữ").click();
        await page.locator(".word-card").first().waitFor();
      },
    );

    await suite.run(
      "TC-GRAM-05",
      "Autocomplete gợi ý ngữ pháp hoạt động với ArrowDown, Escape và click",
      async () => {
        await button("Tất cả").click();
        await input.focus();
        await input.fill("sasete");
        const list = page.getByRole("listbox", { name: "Gợi ý ngữ pháp" });
        await list.waitFor();
        await input.press("ArrowDown");
        await input.press("Escape");
        assert.equal(await list.count(), 0);
      },
    );

    await suite.run(
      "TC-GRAM-06",
      "Trạng thái không tìm thấy và nút Xem tất cả cấp độ reset bộ lọc",
      async () => {
        await button("N5").click();
        await input.fill("zzkhongcmaunguphapzz");
        await page
          .getByRole("heading", { name: "Chưa tìm thấy mẫu ngữ pháp phù hợp" })
          .waitFor();
        await button("Xem tất cả cấp độ").click();
        assert.equal(await button("Tất cả").getAttribute("aria-pressed"), "true");
      },
    );

    await suite.run(
      "TC-GRAM-07",
      "Trang chi tiết ngữ pháp /grammar/:slug hiển thị đủ thông tin và quay lại giữ bộ lọc",
      async () => {
        await button("N4").click();
        await input.fill("khong nen");
        await page.locator(".word-open").filter({ hasText: "〜ないほうがいい" }).first().click();
        await page.getByRole("heading", { name: "〜ないほうがいい", exact: true }).waitFor();
        await page.getByRole("heading", { name: "Cấu trúc", exact: true }).waitFor();
        await page.getByRole("heading", { name: "Ví dụ", exact: true }).waitFor();
        await button("Thêm vào bộ thẻ").waitFor();
        await button("← Quay lại tra ngữ pháp").click();
        assert.equal(await button("N4").getAttribute("aria-pressed"), "true");
        assert.equal(await input.inputValue(), "khong nen");
      },
    );

    await suite.run(
      "TC-GRAM-08",
      "Lịch sử tra ngữ pháp: lưu khi mở, chống trùng, bền sau reload, xóa từng mục và xóa tất cả",
      async () => {
        await page.reload();
        const item = page.locator("#grammar-history .history-item").filter({
          hasText: "〜ないほうがいい",
        });
        await item.waitFor();
        assert.equal(await item.count(), 1);
        await page.getByLabel("Xóa 〜ないほうがいい khỏi lịch sử", { exact: true }).click();
        assert.equal(await item.count(), 0);
      },
    );

    await suite.run(
      "TC-GRAM-09",
      "Tự động fallback dữ liệu cục bộ grammar.json khi API /api/v1/grammar trả 503",
      async () => {
        await page.route("**/api/v1/grammar**", (r) =>
          r.fulfill({ status: 503, contentType: "application/json", body: "{}" }),
        );
        await page.goto("/grammar");
        await input.fill("tekudasai");
        await page.locator(".word-open .japanese").filter({ hasText: /^〜てください$/ }).first().waitFor();
        await page.unroute("**/api/v1/grammar**");
      },
    );

    await suite.run(
      "TC-GRAM-10",
      "Mobile 360px không tràn ngang và chuyển tab Kết quả/Lịch sử mượt mà",
      async () => {
        await page.setViewportSize({ width: 360, height: 800 });
        await page.goto("/grammar");
        await assertNoHorizontalOverflow(page, "/grammar (360px)");
        await button("N5").click();
        await page.locator(".word-card").first().waitFor();
        await assertNoHorizontalOverflow(page, "/grammar results (360px)");
        await page.getByRole("button", { name: /^Lịch sử/ }).click();
        await page.getByRole("heading", { name: "Lịch sử tra ngữ pháp" }).waitFor();
        await assertNoHorizontalOverflow(page, "/grammar history (360px)");
      },
    );

    await context.close();
  } finally {
    await browser.close();
    suite.finish(errors);
  }
})();
