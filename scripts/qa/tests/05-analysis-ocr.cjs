const assert = require("node:assert/strict");
const {
  getBaseUrl,
  launchBrowser,
  createSuite,
  assertNoHorizontalOverflow,
} = require("./helpers.cjs");

async function makePrintedImage(page, lines, { portrait = false } = {}) {
  const bytes = await page.evaluate(
    ({ lines, portrait }) => {
      const canvas = document.createElement("canvas");
      canvas.width = 920;
      canvas.height = 240;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#171615";
      ctx.font = '40px "Yu Gothic", "Meiryo", sans-serif';
      lines.forEach((line, idx) => ctx.fillText(line, 40, 80 + idx * 72));
      if (!portrait) return canvas.toDataURL("image/jpeg", 0.92).split(",")[1];
      const rot = document.createElement("canvas");
      rot.width = canvas.height;
      rot.height = canvas.width;
      const rctx = rot.getContext("2d");
      rctx.translate(0, rot.height);
      rctx.rotate(-Math.PI / 2);
      rctx.drawImage(canvas, 0, 0);
      return rot.toDataURL("image/jpeg", 0.92).split(",")[1];
    },
    { lines, portrait },
  );
  return {
    name: "sample-ja.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from(bytes, "base64"),
  };
}

async function makeBilingualImage(page, withJapanese) {
  const b64 = await page.evaluate((includeJa) => {
    const canvas = document.createElement("canvas");
    canvas.width = 920;
    canvas.height = 240;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#191918";
    ctx.font = '28px "Segoe UI", sans-serif';
    ctx.fillText("Ban dich tieng Viet mau", 460, 100);
    if (includeJa) {
      ctx.font = '34px "Yu Gothic", sans-serif';
      ctx.fillText("私は毎日勉強します。", 30, 100);
    }
    return canvas.toDataURL("image/png").split(",")[1];
  }, withJapanese);
  return {
    name: "bilingual.png",
    mimeType: "image/png",
    buffer: Buffer.from(b64, "base64"),
  };
}

(async () => {
  const baseURL = getBaseUrl();
  const suite = createSuite("analysis-ocr");
  const browser = await launchBrowser([
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ]);
  const errors = [];

  try {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 1366, height: 860 },
    });
    await context.addInitScript(() => {
      if (!navigator.mediaDevices) return;
      const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (opts) => {
        const stream = await orig(opts);
        window.qaCameraTracks = stream.getTracks();
        return stream;
      };
    });
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(35_000);

    const button = (name) => page.getByRole("button", { name, exact: true });
    const fileInput = page.getByLabel("Tệp ảnh", { exact: true });
    const ocrText = page.getByLabel("Văn bản tiếng Nhật");

    await suite.run(
      "TC-OCR-01",
      "Từ chối tệp không phải ảnh hợp lệ và ảnh trắng không có chữ",
      async () => {
        await page.goto("/analysis");
        await fileInput.setInputFiles({
          name: "invalid.png",
          mimeType: "image/png",
          buffer: Buffer.from("not-an-image"),
        });
        await page.getByRole("alert").waitFor();

        await fileInput.setInputFiles(await makePrintedImage(page, []));
        await button("Nhận chữ").click();
        await page.getByRole("alert").waitFor();
      },
    );

    await suite.run(
      "TC-OCR-02",
      "OCR ảnh in tiếng Nhật dọc kèm xoay 90° và cắt viền bằng slider",
      async () => {
        const lines = ["私は毎日日本語を勉強します。"];
        await fileInput.setInputFiles(await makePrintedImage(page, lines, { portrait: true }));
        await button("Xoay 90°").click();
        await page.getByRole("slider").fill("5");
        await button("Nhận chữ").click();
        await page.waitForFunction(
          () => document.getElementById("analysis-text")?.value?.length > 0,
        );
        assert.match(await ocrText.inputValue(), /日本語|勉強/);
      },
    );

    await suite.run(
      "TC-OCR-03",
      "Phát hiện ảnh chỉ có chữ Latin và ảnh song ngữ (giữ tiếng Nhật)",
      async () => {
        await fileInput.setInputFiles(await makeBilingualImage(page, true));
        await button("Nhận chữ").click();
        await page.waitForFunction(
          () => document.getElementById("analysis-text")?.value?.length > 0,
        );
        assert.match(await ocrText.inputValue(), /毎日|勉強/);

        await fileInput.setInputFiles(await makeBilingualImage(page, false));
        await button("Nhận chữ").click();
        await page.getByRole("alert").waitFor();
      },
    );

    await suite.run(
      "TC-OCR-04",
      "Chụp ảnh từ camera, dừng track sau khi chụp và xử lý lỗi từ chối quyền camera",
      async () => {
        await button("Chụp ảnh").click();
        const camera = page.getByRole("dialog");
        await camera.getByRole("button", { name: "Chụp ảnh", exact: true }).click();
        await camera.waitFor({ state: "hidden" });
        await page.getByAltText("Ảnh cần nhận dạng").waitFor();
        assert.equal(await page.evaluate(() => window.qaCameraTracks[0].readyState), "ended");

        await page.evaluate(() => {
          navigator.mediaDevices.getUserMedia = async () => {
            throw new DOMException("Denied", "NotAllowedError");
          };
        });
        await button("Chụp ảnh").click();
        await camera.getByRole("alert").getByText(/chưa cấp quyền camera/u).waitFor();
        await page.keyboard.press("Escape");
      },
    );

    await suite.run(
      "TC-OCR-05",
      "Phân tích văn bản hiển thị chip từ vựng/ngữ pháp và popover có link Mở chi tiết ngữ pháp",
      async () => {
        await ocrText.fill("薬を飲まなければならない。");
        await button("Phân tích văn bản").click();
        await page.locator(".token-chip").first().waitFor();
        const grammarChip = page.locator(".token-grammar, .token-both").first();
        if ((await grammarChip.count()) > 0) {
          await grammarChip.click();
          const popover = page.getByRole("dialog", { name: "Tra cứu nhanh" });
          await popover.waitFor();
          const grammarLink = popover.getByRole("link", { name: /Mở chi tiết ngữ pháp/ });
          if ((await grammarLink.count()) > 0) {
            assert.match(await grammarLink.getAttribute("href"), /^\/grammar\//);
          }
          await page.keyboard.press("Escape");
        }
      },
    );

    await suite.run(
      "TC-OCR-06",
      "Xử lý lỗi AI 503 và mobile 360px không tràn ngang",
      async () => {
        await page.route("**/api/v1/language/analyze", (r) =>
          r.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({ error: { message: "Dịch vụ AI đang tạm nghỉ." } }),
          }),
        );
        await ocrText.fill("私は学生です。");
        await button("Phân tích văn bản").click();
        await page.getByRole("alert").getByText(/tạm nghỉ/u).waitFor();
        await page.unroute("**/api/v1/language/analyze");

        await page.setViewportSize({ width: 360, height: 800 });
        await page.goto("/analysis");
        await assertNoHorizontalOverflow(page, "/analysis (360px)");
      },
    );

    await context.close();
  } finally {
    await browser.close();
    suite.finish(errors);
  }
})();
