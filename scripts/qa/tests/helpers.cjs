const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function loadPlaywright() {
  const pkg = process.env.KOTOBA_PLAYWRIGHT || "playwright";
  try {
    return require(pkg);
  } catch (err) {
    throw new Error(
      `Không tìm thấy thư viện Playwright ("${pkg}").\n` +
        "Hãy cài đặt hoặc trỏ biến môi trường KOTOBA_PLAYWRIGHT tới đường dẫn module playwright.",
      { cause: err },
    );
  }
}

function getBaseUrl(defaultUrl = "http://localhost:5174") {
  return new URL(process.env.KOTOBA_TEST_URL || defaultUrl).origin;
}

function createOutDir(suiteName) {
  const base =
    process.env.KOTOBA_QA_DIR ||
    fs.mkdtempSync(path.join(os.tmpdir(), `kotoba-qa-${suiteName}-`));
  const dir = path.join(base, suiteName);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function launchBrowser(extraArgs = []) {
  const { chromium } = loadPlaywright();
  return chromium.launch({
    headless: process.env.KOTOBA_HEADLESS !== "0",
    ...(process.env.KOTOBA_BROWSER
      ? { executablePath: process.env.KOTOBA_BROWSER }
      : {}),
    ...(extraArgs.length ? { args: extraArgs } : {}),
  });
}

function createSuite(suiteName, outDir = createOutDir(suiteName)) {
  const results = [];
  const startedAt = new Date().toISOString();

  async function run(id, title, fn) {
    const t0 = Date.now();
    try {
      await fn();
      const durationMs = Date.now() - t0;
      results.push({ id, title, status: "PASS", durationMs });
      console.log(`[PASS] ${id}: ${title} (${durationMs}ms)`);
    } catch (err) {
      const durationMs = Date.now() - t0;
      results.push({
        id,
        title,
        status: "FAIL",
        durationMs,
        error: err?.message || String(err),
      });
      console.error(`[FAIL] ${id}: ${title} (${durationMs}ms)\n  -> ${err?.message || err}`);
    }
  }

  function finish(pageErrors = []) {
    const failed = results.filter((r) => r.status === "FAIL");
    const report = {
      suite: suiteName,
      startedAt,
      finishedAt: new Date().toISOString(),
      total: results.length,
      passed: results.length - failed.length,
      failed: failed.length,
      pageErrors,
      cases: results,
    };
    const reportPath = path.join(outDir, "report.json");
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), "utf8");
    console.log(
      `\n=== ${suiteName}: ${report.passed}/${report.total} PASS, ${report.failed} FAIL ===`,
    );
    console.log(`Report: ${reportPath}`);
    if (pageErrors.length > 0) {
      console.error("Page errors:", pageErrors);
    }
    if (failed.length > 0 || pageErrors.length > 0) {
      process.exitCode = 1;
    }
    return report;
  }

  return { run, finish, outDir };
}

async function assertNoHorizontalOverflow(page, label = "") {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  assert.equal(
    overflow,
    false,
    `Phát hiện tràn ngang (horizontal overflow)${label ? ` tại ${label}` : ""}`,
  );
}

async function loginTestUser(page, baseUrl = getBaseUrl()) {
  await page.goto(baseUrl);
  const result = await page.evaluate(async () => {
    const csrfRes = await fetch("/api/v1/auth/csrf");
    if (!csrfRes.ok) {
      return { status: csrfRes.status, body: await csrfRes.text() };
    }
    const { requestToken } = await csrfRes.json();
    const login = await fetch("/api/v1/auth/google", {
      method: "POST",
      headers: {
        "X-CSRF-TOKEN": requestToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        credential: "valid-test:qa-" + Date.now() + "-" + Math.random().toString(16).slice(2),
      }),
    });
    return { status: login.status, body: await login.text() };
  });
  assert.equal(
    result.status,
    200,
    `Cần chạy script này với Kotoba.BrowserHost (hỗ trợ valid-test:*). Status=${result.status}, Body=${result.body}`,
  );
}

async function drawStrokes(page, pad, strokes, touch = false) {
  const box = await pad.boundingBox();
  assert.ok(box, "Không tìm thấy khung canvas Bảng vẽ Kanji");
  const cdp = touch ? await page.context().newCDPSession(page) : null;
  try {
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
        for (const p of points) {
          await cdp.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: [{ ...xy(p), id: 1 }],
          });
        }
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
  } finally {
    if (cdp) await cdp.detach();
  }
}

const STROKE_MOUNTAIN = [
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

const STROKE_SUN = [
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

module.exports = {
  loadPlaywright,
  getBaseUrl,
  createOutDir,
  launchBrowser,
  createSuite,
  assertNoHorizontalOverflow,
  loginTestUser,
  drawStrokes,
  STROKE_MOUNTAIN,
  STROKE_SUN,
};
