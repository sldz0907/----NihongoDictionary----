const assert = require("node:assert/strict");
const { chromium } = require(process.env.KOTOBA_PLAYWRIGHT || "playwright");

const baseURL = process.env.KOTOBA_TEST_URL || "http://localhost:5174";

async function bilingualImage(page, withJapanese) {
  const png = await page.evaluate((includeJapanese) => {
    const canvas = document.createElement("canvas");
    canvas.width = 940;
    canvas.height = 280;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#191918";
    ctx.font = '27px "Segoe UI"';
    ctx.fillText("Bản dịch tiếng Việt dành cho người học", 24, 42);
    ctx.fillText("Em gái tôi đang đọc sách.", 484, 101);
    ctx.fillText("Đây là một đoạn tiếng Việt.", 484, 145);
    ctx.fillText("Từ vựng thường dùng", 484, 260);
    if (includeJapanese) {
      ctx.font = '32px "Yu Gothic"';
      ctx.fillText("妹は本を", 24, 101);
      ctx.fillText("読んでいます。", 24, 145);
      ctx.fillText("私は毎日日本語を勉強します。", 24, 207);
      ctx.fillText("図書館", 24, 260);
    }
    return canvas.toDataURL("image/png").split(",")[1];
  }, withJapanese);
  return {
    name: "song-ngu.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  };
}

async function printedImage(page, lines, { skew = 0, portrait = false } = {}) {
  const bytes = await page.evaluate(
    ({ lines, skew, portrait }) => {
      const canvas = document.createElement("canvas");
      canvas.width = 920;
      canvas.height = 244;
      const ctx = canvas.getContext("2d");
      const light = ctx.createLinearGradient(0, 0, 920, 244);
      light.addColorStop(0, skew ? "#bdb7ad" : "#ffffff");
      light.addColorStop(1, "#ffffff");
      ctx.fillStyle = light;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.translate(65, 77);
      ctx.rotate((skew * Math.PI) / 180);
      ctx.fillStyle = "#171615";
      ctx.font = `42px "${skew ? "Meiryo" : "Yu Gothic"}", sans-serif`;
      lines.forEach((line, index) => ctx.fillText(line, 0, index * 73));
      if (!portrait) return canvas.toDataURL("image/jpeg", 0.92).split(",")[1];
      const rotated = document.createElement("canvas");
      rotated.width = canvas.height;
      rotated.height = canvas.width;
      const rotatedCtx = rotated.getContext("2d");
      rotatedCtx.translate(0, rotated.height);
      rotatedCtx.rotate(-Math.PI / 2);
      rotatedCtx.drawImage(canvas, 0, 0);
      return rotated.toDataURL("image/jpeg", 0.92).split(",")[1];
    },
    { lines, skew, portrait },
  );
  return {
    name: "chữ-nhật.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from(bytes, "base64"),
  };
}

async function run() {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.KOTOBA_BROWSER || undefined,
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  });
  try {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 1300, height: 860 },
    });
    const postRequests = [];
    const pageErrors = [];
    await context.route("**/*", (route) => {
      const request = route.request();
      if (new URL(request.url()).origin !== new URL(baseURL).origin)
        return route.abort();
      if (request.method() !== "GET") postRequests.push(request.method());
      return route.continue();
    });
    await context.addInitScript(() => {
      if (!navigator.mediaDevices) return;
      const getStream = navigator.mediaDevices.getUserMedia.bind(
        navigator.mediaDevices,
      );
      navigator.mediaDevices.getUserMedia = async (options) => {
        const stream = await getStream(options);
        window.testCameraTracks = stream.getTracks();
        return stream;
      };
    });
    const page = await context.newPage();
    page.on("pageerror", (error) => pageErrors.push(error.message));
    page.setDefaultTimeout(30_000);
    const button = (name) => page.getByRole("button", { name, exact: true });

    const seed = "tôi muốn uống nước";
    await page.goto(
      "/analysis?" + new URLSearchParams({ direction: "ja", q: seed }),
    );
    await page
      .getByRole("heading", { name: "Phân tích ảnh tiếng Nhật" })
      .waitFor();
    await button("Dịch câu").click();
    assert.equal(
      await page.getByLabel("Văn bản tiếng Việt").inputValue(),
      seed,
    );
    await button("Dịch").click();
    const seededTranslation = page.locator(".translated-text");
    await seededTranslation.waitFor();
    assert.match(await seededTranslation.innerText(), /水[をが]飲みたい/u);

    await page.goto("/dictionary");
    await button("Ngữ pháp").click();
    await page
      .getByRole("heading", { name: "Tra ngữ pháp", exact: true })
      .waitFor();
    await page.getByLabel("Cấp độ").selectOption("N4");
    await page.getByRole("searchbox").fill("khong nen");
    await page.getByText("〜ないほうがいい", { exact: true }).click();
    await page
      .getByText("この道を通らないほうがいい。", { exact: true })
      .waitFor();
    await page.getByLabel("Cấp độ hoặc nhóm").selectOption("Kính ngữ");
    await page.getByRole("searchbox").fill("させていただく");
    await page.getByText("〜させていただく", { exact: true }).click();
    await page.getByText("Xin phép tự giới thiệu.", { exact: true }).waitFor();
    await button("Hán tự").click();
    await page
      .getByRole("heading", { name: "Tra Hán tự", exact: true })
      .waitFor();
    await button("Dịch câu").click();

    await page
      .getByLabel("Văn bản tiếng Nhật")
      .fill("私は毎日図書館で本を読みます。");
    await button("Dịch").click();
    const translated = page.locator(".translated-text");
    await translated.waitFor();
    assert.match(await translated.innerText(), /đọc sách.*thư viện/iu);
    assert.match(await translated.innerText(), /mỗi ngày/iu);
    await page.getByText(/Bản dịch (từ mô hình|tham khảo)/u).waitFor();
    await button("Việt → Nhật").click();
    await page
      .getByLabel("Văn bản tiếng Việt")
      .fill("Tuần sau anh ấy sẽ mua vé.");
    await button("Dịch").click();
    await translated.waitFor();
    assert.match(
      await translated.innerText(),
      /来週.*(?:切符|券|チケット)を買/u,
    );

    await page
      .getByLabel("Văn bản tiếng Việt")
      .fill("Hôm qua tôi đã mua một quyển sách mới.");
    await button("Dịch").click();
    await translated.waitFor();
    assert.match(await translated.innerText(), /昨日.*新しい本を.*買/u);

    await page
      .getByLabel("Văn bản tiếng Việt")
      .fill("Vì gió mạnh nên tôi đóng cửa sổ.");
    await button("Dịch").click();
    await page
      .getByText("風が強いので、窓を閉めます。", { exact: true })
      .waitFor();

    await page
      .getByLabel("Văn bản tiếng Việt")
      .fill("Tôi xin phép được chia sẻ tài liệu.");
    await button("Dịch").click();
    await page
      .getByText("資料を共有させていただきます。", { exact: true })
      .waitFor();

    await button("Nhật → Việt").click();
    await page
      .getByLabel("Văn bản tiếng Nhật")
      .fill("今日は暑いので、家にいます。");
    await button("Dịch").click();
    await page
      .getByText("Vì hôm nay trời nóng nên tôi ở nhà.", { exact: true })
      .waitFor();

    const japanese = page.getByLabel("Văn bản tiếng Nhật");
    await japanese.fill("最近の出来事を話させていただきます");
    await button("Dịch").click();
    await page
      .getByText("Xin phép kể về những chuyện xảy ra gần đây.", { exact: true })
      .waitFor();
    await page
      .getByText("Bản dịch theo mẫu ngữ pháp", { exact: true })
      .waitFor();

    await japanese.fill("先週の出来事について説明させて頂きます。");
    await button("Dịch").click();
    await page
      .getByText("Xin phép giải thích về những chuyện xảy ra tuần trước.", {
        exact: true,
      })
      .waitFor();

    await japanese.fill("ベトナムでは、天気が寒くなって、気温は12度ぐらいです");
    await button("Dịch").click();
    await page
      .getByText("Ở Việt Nam, trời trở lạnh và nhiệt độ khoảng 12°C.", {
        exact: true,
      })
      .waitFor();
    await japanese.fill(
      "東京では、明日は、暖かくなって、最高気温は約23.5度です。",
    );
    await button("Dịch").click();
    await page
      .getByText(
        "Ở Tokyo, ngày mai, trời ấm lên và nhiệt độ cao nhất khoảng 23,5°C.",
        { exact: true },
      )
      .waitFor();
    await button("Việt → Nhật").click();
    await page
      .getByLabel("Văn bản tiếng Việt")
      .fill("Ở Hà Nội, trời lạnh và nhiệt độ khoảng 7 độ C.");
    await button("Dịch").click();
    await page
      .getByText("ハノイでは、寒くて、気温は7度ぐらいです。", { exact: true })
      .waitFor();

    await button("Phân tích ảnh").click();
    const fileInput = page.getByLabel("Tệp ảnh", { exact: true });
    await fileInput.setInputFiles({
      name: "bad.png",
      mimeType: "image/png",
      buffer: Buffer.from("invalid image"),
    });
    await page
      .getByRole("alert")
      .getByText(/ảnh JPEG, PNG hoặc WebP/u)
      .waitFor();
    await fileInput.setInputFiles(await printedImage(page, []));
    await button("Nhận chữ").click();
    await page
      .getByRole("alert")
      .getByText(/Chưa thấy chữ in/u)
      .waitFor();

    const lines = [
      "私は毎日日本語を勉強します。",
      "ここで写真を撮らないでください。",
    ];
    await fileInput.setInputFiles(
      await printedImage(page, lines, { portrait: true }),
    );
    await button("Xoay 90°").click();
    await page.getByRole("slider").fill("5");
    await button("Nhận chữ").click();
    const ocrText = page.getByLabel("Văn bản tiếng Nhật");
    await page.waitForFunction(
      () => document.getElementById("analysis-text").value.length > 0,
    );
    assert.equal(await ocrText.inputValue(), lines.join("\n"));

    const skewed = ["妹は本を読んでいます。", "今日はいい天気です。"];
    await fileInput.setInputFiles(
      await printedImage(page, skewed, { skew: -5 }),
    );
    await page.waitForFunction(
      () => document.getElementById("analysis-text").value === "",
    );
    await button("Nhận chữ").click();
    await page.waitForFunction(
      () => document.getElementById("analysis-text").value.length > 0,
    );
    assert.equal(await ocrText.inputValue(), skewed.join("\n"));

    await ocrText.fill("薬を飲まなければならない。");
    await button("Phân tích văn bản").click();
    await page.getByText("Tôi phải uống thuốc.", { exact: true }).waitFor();
    await page.getByText("〜なければならない", { exact: true }).waitFor();
    await page.getByRole("link", { name: "飲む", exact: true }).waitFor();
    assert.ok(!new URL(page.url()).searchParams.has("text"));

    await fileInput.setInputFiles(await bilingualImage(page, true));
    await page.waitForFunction(
      () => document.getElementById("analysis-text").value === "",
    );
    await button("Nhận chữ").click();
    await page.getByText(/Đã bỏ qua .* vùng chữ Latin/u).waitFor();
    assert.equal(
      await ocrText.inputValue(),
      "妹は本を読んでいます。\n私は毎日日本語を勉強します。\n図書館",
    );
    await button("Phân tích văn bản").click();
    await page
      .getByText("Em gái tôi đang đọc sách.", { exact: true })
      .waitFor();
    await page.getByRole("link", { name: "図書館", exact: true }).waitFor();
    await fileInput.setInputFiles(await bilingualImage(page, false));
    await page.waitForFunction(
      () => document.getElementById("analysis-text").value === "",
    );
    await button("Nhận chữ").click();
    await page
      .getByRole("alert")
      .getByText(/Ảnh có chữ Latin/u)
      .waitFor();

    await button("Chụp ảnh").click();
    const camera = page.getByRole("dialog");
    await camera.getByRole("button", { name: "Chụp ảnh", exact: true }).click();
    await camera.waitFor({ state: "hidden" });
    await page.getByAltText("Ảnh cần nhận dạng").waitFor();
    assert.equal(
      await page.evaluate(() => window.testCameraTracks[0].readyState),
      "ended",
    );

    await page.evaluate(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        throw new DOMException("Camera permission denied", "NotAllowedError");
      };
    });
    await button("Chụp ảnh").click();
    await camera
      .getByRole("alert")
      .getByText(/chưa cấp quyền camera/u)
      .waitFor();
    const fileChooser = page.waitForEvent("filechooser");
    await camera.getByRole("button", { name: "Chọn ảnh có sẵn" }).click();
    await (await fileChooser).setFiles(await printedImage(page, lines));
    await camera.waitFor({ state: "hidden" });

    await page.setViewportSize({ width: 360, height: 780 });
    for (const route of ["/analysis", "/translate", "/grammar"]) {
      await page.goto(route);
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
    }
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(postRequests, []);
    console.log(
      "Passed: grammar lookup, bidirectional translation, numeric weather, mixed and Latin-only image detection, Japanese sentence reconstruction, OCR, camera and mobile layout.",
    );
  } finally {
    await browser.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
