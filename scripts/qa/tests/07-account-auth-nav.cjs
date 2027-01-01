const assert = require("node:assert/strict");
const {
  getBaseUrl,
  launchBrowser,
  createSuite,
  assertNoHorizontalOverflow,
  loginTestUser,
} = require("./helpers.cjs");

(async () => {
  const baseURL = getBaseUrl("http://localhost:5176");
  const suite = createSuite("account-auth-nav");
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

    const button = (name) => page.getByRole("button", { name, exact: true });

    await suite.run(
      "TC-AUTH-01",
      "Trang /login chỉ hỗ trợ đăng nhập Google thật (không có nút tài khoản mẫu)",
      async () => {
        await page.goto("/login");
        await page.getByRole("heading", { name: "Đăng nhập Google", exact: true }).waitFor();
        assert.equal(await page.getByText("Dùng tài khoản mẫu", { exact: true }).count(), 0);
      },
    );

    await suite.run(
      "TC-AUTH-02",
      "Yêu cầu ghi /api/v1/learning/* thiếu X-CSRF-TOKEN bị từ chối với 400",
      async () => {
        await loginTestUser(page, baseURL);
        const status = await page.evaluate(async () => {
          const res = await fetch("/api/v1/learning/decks", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: "No CSRF", description: "" }),
          });
          return res.status;
        });
        assert.equal(status, 400);
      },
    );

    await suite.run(
      "TC-AUTH-03",
      "Trang /account hiển thị KPI học tập, biểu đồ và đăng xuất thành công",
      async () => {
        await page.goto("/account");
        await page.getByText("Chuỗi học liên tục", { exact: true }).waitFor();
        await page.getByText("Tổng số từ đã tra", { exact: true }).waitFor();
        await page.getByRole("heading", { name: "Thống kê số từ đã học hàng ngày" }).waitFor();
        await button("7 ngày").click();
        await button("30 ngày").click();
        await button("Đăng xuất").click();
        await page.getByRole("heading", { name: "Đăng nhập Google", exact: true }).waitFor();
      },
    );

    await suite.run(
      "TC-AUTH-04",
      "Điều hướng sidebar, breadcrumb, title, trang 404 và menu mobile 360px",
      async () => {
        await page.goto("/grammar");
        assert.match(await page.title(), /Tra ngữ pháp/);
        await page.goto("/khong-ton-tai");
        await page.getByRole("heading", { name: "Không tìm thấy trang", exact: true }).waitFor();
        await button("Về tra từ").click();
        await page.getByRole("heading", { name: "Tra từ điển", exact: true }).waitFor();

        await page.setViewportSize({ width: 360, height: 800 });
        await page.getByRole("button", { name: "Mở menu", exact: true }).click();
        await page.getByRole("complementary", { name: "Điều hướng chính" }).waitFor();
        await page.keyboard.press("Escape");
        await assertNoHorizontalOverflow(page, "mobile shell (360px)");
      },
    );

    await context.close();
  } finally {
    await browser.close();
    suite.finish(errors);
  }
})();
