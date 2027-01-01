import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const includeE2e = args.includes("--e2e");
const onlyArg = args.find((a) => a.startsWith("--only="));
const onlySet = onlyArg
  ? new Set(
      onlyArg
        .slice("--only=".length)
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    )
  : null;

const suites = [
  { key: "unit", label: "Offline Unit Tests", cmd: [process.execPath, "--test", path.join(__dirname, "00-offline-unit.test.mjs")], e2e: false },
  { key: "dict", label: "Dictionary Vocab (E2E)", cmd: [process.execPath, path.join(__dirname, "01-dictionary-vocab.cjs")], e2e: true },
  { key: "kanji", label: "Kanji Draw (E2E)", cmd: [process.execPath, path.join(__dirname, "02-kanji-draw.cjs")], e2e: true },
  { key: "grammar", label: "Grammar Lookup (E2E)", cmd: [process.execPath, path.join(__dirname, "03-grammar-lookup.cjs")], e2e: true },
  { key: "translate", label: "Translation (E2E)", cmd: [process.execPath, path.join(__dirname, "04-translation.cjs")], e2e: true },
  { key: "ocr", label: "Analysis & OCR (E2E)", cmd: [process.execPath, path.join(__dirname, "05-analysis-ocr.cjs")], e2e: true },
  { key: "study", label: "Study & Flashcards (E2E)", cmd: [process.execPath, path.join(__dirname, "06-study-flashcards.cjs")], e2e: true },
  { key: "auth", label: "Account, Auth & Nav (E2E)", cmd: [process.execPath, path.join(__dirname, "07-account-auth-nav.cjs")], e2e: true },
];

const selected = suites.filter((s) => {
  if (onlySet) return onlySet.has(s.key);
  return includeE2e ? true : !s.e2e;
});

if (!selected.length) {
  console.error("Không có suite nào khớp với tham số --only.");
  process.exit(1);
}

const summary = [];
let hasFailure = false;

for (const s of selected) {
  console.log(`\n>>> Running [${s.key}] ${s.label}`);
  const t0 = Date.now();
  const res = spawnSync(s.cmd[0], s.cmd.slice(1), { stdio: "inherit", env: process.env });
  const ok = res.status === 0;
  if (!ok) hasFailure = true;
  summary.push({
    key: s.key,
    label: s.label,
    status: ok ? "PASS" : "FAIL",
    ms: Date.now() - t0,
  });
}

console.log("\n================ TEST SUMMARY ================");
for (const row of summary) {
  console.log(`[${row.status}] ${row.key.padEnd(10)} ${row.label.padEnd(28)} ${row.ms}ms`);
}
console.log("==============================================");
process.exit(hasFailure ? 1 : 0);
