import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { connect } from "node:net";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("../", import.meta.url)));
const state =
  process.env.KOTOBA_DEV_STATE ||
  join(homedir(), "Documents", "ChatGPT", "Từ điển Việt- Nhật", ".kotoba-dev");
const apiDir = join(root, "backend", "src", "Kotoba.Api");
const apiDll = join(apiDir, "bin", "Release", "net10.0", "Kotoba.Api.dll");
const aiDir = join(root, "backend", "ai");
const aiPython =
  process.platform === "win32"
    ? join(aiDir, ".venv", "Scripts", "python.exe")
    : join(aiDir, ".venv", "bin", "python");
const distDir = join(root, "dist");
const viteBin = join(root, "node_modules", "vite", "bin", "vite.js");
const userSecretsId = "3c3855fb-c03c-4a23-844c-23fa1efca15c";

const args = process.argv.slice(2);
const skipBuild = args.includes("--skip-build");
const portArgIdx = args.indexOf("--port");
const portRaw =
  portArgIdx >= 0 && args[portArgIdx + 1]
    ? args[portArgIdx + 1]
    : process.env.KOTOBA_SELFHOST_PORT || "8080";
const port = Number.parseInt(portRaw, 10);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`Cổng không hợp lệ: ${portRaw}`);
  process.exit(1);
}

const localUrl = `http://127.0.0.1:${port}`;
const aiUrl = "http://127.0.0.1:8001";
const children = [];
let stopping = false;

function listening(targetPort, host = "127.0.0.1") {
  return new Promise((donePromise) => {
    const socket = connect({ port: targetPort, host });
    const done = (value) => {
      socket.destroy();
      donePromise(value);
    };
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
    socket.setTimeout(500, () => done(false));
  });
}

function stop(code, message) {
  if (stopping) return;
  stopping = true;
  if (message) console.error(message);
  for (const child of children) {
    if (!child.killed) child.kill();
  }
  process.exit(code);
}

function spawnManaged(name, executable, cmdArgs, options = {}) {
  const child = spawn(executable, cmdArgs, {
    stdio: options.stdio ?? "inherit",
    windowsHide: options.windowsHide ?? false,
    cwd: options.cwd,
    env: options.env,
  });
  children.push(child);
  child.once("error", (error) => stop(1, `[${name}] Lỗi khởi động: ${error.message}`));
  child.once("exit", (code) => {
    if (!stopping) {
      stop(code || 1, `[${name}] Đã dừng (exit code ${code ?? "unknown"}).`);
    }
  });
  return child;
}

function flattenSecrets(obj, targetEnv, prefix = "") {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return;
  for (const [rawKey, value] of Object.entries(obj)) {
    const normalizedKey = rawKey.replaceAll(":", "__");
    const envKey = prefix ? `${prefix}__${normalizedKey}` : normalizedKey;
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      flattenSecrets(value, targetEnv, envKey);
    } else if (value !== null && value !== undefined) {
      if (!targetEnv[envKey]) {
        targetEnv[envKey] = String(value);
      }
    }
  }
}

function loadUserSecretsIntoEnv(targetEnv) {
  const secretsPath =
    process.platform === "win32"
      ? join(
          process.env.APPDATA || join(homedir(), "AppData", "Roaming"),
          "Microsoft",
          "UserSecrets",
          userSecretsId,
          "secrets.json",
        )
      : join(
          homedir(),
          ".microsoft",
          "usersecrets",
          userSecretsId,
          "secrets.json",
        );

  if (!existsSync(secretsPath)) return false;
  const raw = readFileSync(secretsPath, "utf8").replace(/^\uFEFF/, "");
  const parsed = JSON.parse(raw);
  flattenSecrets(parsed, targetEnv);
  return true;
}

function resolveCloudflared() {
  const fallback = "D:\\Kotoba-local\\tools\\cloudflared.exe";
  try {
    const cmd = process.platform === "win32" ? "where.exe" : "which";
    const found = execFileSync(cmd, ["cloudflared"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
    })
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean);
    if (found && existsSync(found)) return found;
  } catch {
    // Ignore PATH lookup errors and try fallback.
  }
  if (existsSync(fallback)) return fallback;
  throw new Error(
    `Không tìm thấy cloudflared. Hãy cài cloudflared vào PATH hoặc đặt tại ${fallback}`,
  );
}

async function waitForHttpOk(url, timeoutMs, label, checkJson) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const resp = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (resp.ok) {
        if (!checkJson) return await resp.json().catch(() => ({}));
        const data = await resp.json().catch(() => null);
        if (checkJson(data)) return data;
      }
    } catch {
      // Retry until deadline.
    }
    await delay(750);
  }
  throw new Error(`${label} chưa sẵn sàng sau ${Math.round(timeoutMs / 1000)}s (${url}).`);
}

async function main() {
  // 1. PostgreSQL (portable local DB)
  if (await listening(55432, "127.0.0.1")) {
    console.log("[postgres] Đang chạy sẵn trên 127.0.0.1:55432.");
  } else {
    const locationFile = join(state, "pg-location");
    if (!existsSync(locationFile)) {
      throw new Error(
        `Không tìm thấy ${locationFile}. Hãy khởi động PostgreSQL trước theo backend/README.md.`,
      );
    }
    const pgRoot = readFileSync(locationFile, "utf8").trim();
    console.log("[postgres] Đang khởi động PostgreSQL cục bộ ...");
    execFileSync(
      join(pgRoot, "pgsql", "bin", "pg_ctl.exe"),
      ["start", "-D", join(pgRoot, "db"), "-l", join(pgRoot, "postgres.log"), "-w"],
      { stdio: "inherit", windowsHide: true },
    );
  }

  // 2. Python AI Service (127.0.0.1:8001)
  if (await listening(8001, "127.0.0.1")) {
    console.log("[kotoba-ai] Đang chạy sẵn trên 127.0.0.1:8001 (tái sử dụng).");
  } else {
    if (!existsSync(aiPython)) {
      throw new Error(`Không tìm thấy Python venv tại ${aiPython}`);
    }
    console.log("[kotoba-ai] Đang khởi động FastAPI AI service trên 127.0.0.1:8001 ...");
    spawnManaged(
      "kotoba-ai",
      aiPython,
      ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8001"],
      { cwd: aiDir },
    );
    await waitForHttpOk(`${aiUrl}/health`, 45_000, "AI Service");
    console.log("[kotoba-ai] Đã sẵn sàng.");
  }

  // 3. Build frontend dist/ with server AI mode enabled
  const needFrontendBuild = !skipBuild || !existsSync(join(distDir, "index.html"));
  if (needFrontendBuild) {
    if (!existsSync(viteBin)) {
      throw new Error("Chạy npm ci một lần để cài thư viện frontend.");
    }
    console.log("[frontend] Đang build dist/ (VITE_KOTOBA_SERVER_LANGUAGE=1) ...");
    execFileSync(process.execPath, [viteBin, "build"], {
      cwd: root,
      env: { ...process.env, VITE_KOTOBA_SERVER_LANGUAGE: "1" },
      stdio: "inherit",
    });
  } else {
    console.log("[frontend] Dùng lại dist/ có sẵn (--skip-build).");
  }

  // 4. Build & start .NET API serving dist/ + /api/v1/*
  const portableDotnet = join(state, "sdk", "dotnet.exe");
  const dotnet = existsSync(portableDotnet) ? portableDotnet : "dotnet";
  const dotnetEnv = { ...process.env };
  if (dotnet === portableDotnet) {
    dotnetEnv.DOTNET_CLI_HOME ??= join(state, "cli");
    dotnetEnv.NUGET_PACKAGES ??= join(state, "nuget");
  }

  const needApiBuild = !skipBuild || !existsSync(apiDll);
  if (needApiBuild) {
    console.log("[api] Đang build Kotoba.Api (Release) ...");
    execFileSync(dotnet, ["build", apiDir, "-c", "Release", "--nologo"], {
      cwd: root,
      env: dotnetEnv,
      stdio: "inherit",
    });
  } else {
    console.log("[api] Dùng lại Kotoba.Api.dll có sẵn (--skip-build).");
  }

  if (await listening(port, "127.0.0.1")) {
    console.log(`[api] Đang chạy sẵn trên ${localUrl} (tái sử dụng).`);
  } else {
    const apiEnv = { ...dotnetEnv };
    const loadedSecrets = loadUserSecretsIntoEnv(apiEnv);
    if (loadedSecrets) {
      console.log("[api] Đã nạp cấu hình cục bộ từ UserSecrets.");
    }
    if (!apiEnv.ConnectionStrings__Kotoba && !apiEnv.DATABASE_URL) {
      throw new Error(
        "Thiếu ConnectionStrings__Kotoba hoặc DATABASE_URL trong UserSecrets / biến môi trường.",
      );
    }
    const keysDir = join(state, "keys");
    mkdirSync(keysDir, { recursive: true });
    apiEnv.ASPNETCORE_ENVIRONMENT = "Production";
    apiEnv.ASPNETCORE_WEBROOT = distDir;
    apiEnv.KOTOBA_HTTPS_PROXY = "true";
    apiEnv.AiService__BaseUrl = aiUrl;
    apiEnv.DataProtection__KeyRingPath = keysDir;

    console.log(`[api] Đang khởi động Kotoba.Api trên ${localUrl} (Production) ...`);
    spawnManaged(
      "api",
      dotnet,
      [
        "bin/Release/net10.0/Kotoba.Api.dll",
        "--urls",
        localUrl,
        "--webroot",
        distDir,
      ],
      { cwd: apiDir, env: apiEnv },
    );
  }

  await waitForHttpOk(
    `${localUrl}/api/v1/health`,
    30_000,
    "Kotoba API",
    (data) => data?.status === "ready",
  );
  const aiHealth = await fetch(`${localUrl}/api/v1/health/ai`, {
    signal: AbortSignal.timeout(5000),
  })
    .then((r) => r.json())
    .catch(() => ({ status: "unavailable" }));
  console.log(`[api] Sẵn sàng! AI qua proxy: ${aiHealth?.status ?? "unknown"}`);

  // 5. Expose full app via Cloudflare Tunnel (HTTPS)
  const cloudflared = resolveCloudflared();
  const tunnelToken = process.env.CLOUDFLARED_TUNNEL_TOKEN?.trim();

  if (tunnelToken) {
    console.log("[cloudflared] Đang chạy Named Tunnel bằng CLOUDFLARED_TUNNEL_TOKEN ...");
    spawnManaged(
      "cloudflared",
      cloudflared,
      ["tunnel", "--no-autoupdate", "run", "--token", tunnelToken],
      { stdio: "inherit" },
    );
    console.log("");
    console.log("============================================================");
    console.log("  Kotoba Self-Host đang chạy (Cloudflare Named Tunnel)");
    console.log(`  Local URL : ${localUrl}`);
    console.log("  Nhấn Ctrl+C để dừng toàn bộ dịch vụ.");
    console.log("  Lưu ý: Tắt máy hoặc đóng cửa sổ này web sẽ ngừng hoạt động.");
    console.log("============================================================");
    console.log("");
    return;
  }

  console.log(`[cloudflared] Đang mở HTTPS Quick Tunnel tới ${localUrl} ...`);
  const cfChild = spawnManaged(
    "cloudflared",
    cloudflared,
    ["tunnel", "--url", localUrl, "--no-autoupdate"],
    { stdio: ["ignore", "pipe", "pipe"] },
  );

  const publicUrl = await new Promise((resolveUrl, rejectUrl) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        rejectUrl(new Error("Quá thời gian chờ URL trycloudflare.com (30s)."));
      }
    }, 30_000);

    const onChunk = (chunk) => {
      const text = chunk.toString("utf8");
      const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
      if (match && !settled) {
        settled = true;
        clearTimeout(timer);
        resolveUrl(match[0]);
      }
    };
    cfChild.stdout?.on("data", onChunk);
    cfChild.stderr?.on("data", onChunk);
    cfChild.once("exit", (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        rejectUrl(new Error(`cloudflared thoát sớm (code ${code ?? "unknown"}).`));
      }
    });
  });

  console.log("");
  console.log("============================================================");
  console.log(`  Public HTTPS URL : ${publicUrl}`);
  console.log(`  Health Check     : ${publicUrl}/api/v1/health`);
  console.log(`  AI Check         : ${publicUrl}/api/v1/health/ai`);
  console.log(`  Local URL        : ${localUrl}`);
  console.log("  Nhấn Ctrl+C để dừng. Tắt máy hoặc đóng cửa sổ này web sẽ tắt.");
  console.log("============================================================");
  console.log("");
}

process.once("SIGINT", () => stop(0));
process.once("SIGTERM", () => stop(0));
main().catch((error) => stop(1, error.message));
