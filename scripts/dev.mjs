import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { connect } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const state =
  process.env.KOTOBA_DEV_STATE ||
  join(homedir(), "Documents", "ChatGPT", "Từ điển Việt- Nhật", ".kotoba-dev");
const api = join(root, "backend", "src", "Kotoba.Api");
const aiDir = join(root, "backend", "ai");
const aiPython =
  process.platform === "win32"
    ? join(aiDir, ".venv", "Scripts", "python.exe")
    : join(aiDir, ".venv", "bin", "python");
const vite = join(root, "node_modules", "vite", "bin", "vite.js");
const url = "http://localhost:5174";
const children = [];

function listening(port, host) {
  return new Promise((resolve) => {
    const socket = connect({ port, host });
    const done = (value) => {
      socket.destroy();
      resolve(value);
    };
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
    socket.setTimeout(500, () => done(false));
  });
}

function start(name, executable, args, options = {}) {
  const child = spawn(executable, args, { stdio: "inherit", ...options });
  children.push(child);
  child.once("error", (error) => stop(1, `${name}: ${error.message}`));
  child.once("exit", (code) => stop(code || 1, `${name} đã dừng.`));
}

function stop(code, message) {
  if (message) console.error(message);
  for (const child of children) child.kill();
  process.exit(code);
}

async function main() {
  const viteRunning =
    (await listening(5174, "localhost")) ||
    (await listening(5174, "127.0.0.1"));
  if (!viteRunning && !existsSync(vite)) {
    throw new Error("Chạy npm ci một lần để cài các thư viện frontend.");
  }

  if (!(await listening(55432, "127.0.0.1"))) {
    const location = join(state, "pg-location");
    if (!existsSync(location)) {
      throw new Error("Hãy khởi động PostgreSQL theo backend/README.md.");
    }
    const pg = readFileSync(location, "utf8").trim();
    execFileSync(
      join(pg, "pgsql", "bin", "pg_ctl.exe"),
      ["start", "-D", join(pg, "db"), "-l", join(pg, "postgres.log"), "-w"],
      { stdio: "inherit", windowsHide: true },
    );
  }

  if (!(await listening(8001, "127.0.0.1")) && existsSync(aiPython)) {
    start(
      "AI Service",
      aiPython,
      ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8001"],
      { cwd: aiDir },
    );
  }

  if (
    !(await listening(7043, "localhost")) &&
    !(await listening(7043, "127.0.0.1"))
  ) {
    const portable = join(state, "sdk", "dotnet.exe");
    const dotnet = existsSync(portable) ? portable : "dotnet";
    const env = { ...process.env };
    if (dotnet === portable) {
      env.DOTNET_CLI_HOME ??= join(state, "cli");
      env.NUGET_PACKAGES ??= join(state, "nuget");
    }
    execFileSync(dotnet, ["build", api, "-c", "Release", "--nologo"], {
      cwd: root,
      env,
      stdio: "inherit",
    });
    start(
      "Backend",
      dotnet,
      [
        "bin/Release/net10.0/Kotoba.Api.dll",
        "--urls",
        "https://localhost:7043",
        "--environment",
        "Development",
      ],
      { cwd: api, env },
    );
  }

  if (!viteRunning)
    start("Frontend", process.execPath, [vite, "--host", "localhost"], {
      cwd: root,
    });

  for (let attempt = 0; attempt < 30; attempt++) {
    const response = await fetch(`${url}/api/v1/health`, {
      signal: AbortSignal.timeout(1500),
    }).catch(() => null);
    if (
      response?.ok &&
      (await response.json().catch(() => null))?.status === "ready"
    ) {
      console.log(`Kotoba đang chạy tại ${url}`);
      return;
    }
    await delay(500);
  }
  throw new Error(
    "Kotoba chưa sẵn sàng. Xem log phía trên hoặc backend/README.md.",
  );
}

process.once("SIGINT", () => stop(0));
process.once("SIGTERM", () => stop(0));
main().catch((error) => stop(1, error.message));
