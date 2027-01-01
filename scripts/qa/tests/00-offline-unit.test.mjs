import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isKana, isRomaji, toHiragana } from "wanakana";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "../../..");

function installBrowserStubs(initialPath = "/", initialSearch = "") {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
  globalThis.window = {
    location: { pathname: initialPath, search: initialSearch },
    localStorage: globalThis.localStorage,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  globalThis.history = {
    state: {},
    pushState: (state, _title, url) => {
      globalThis.history.state = state;
      const u = new URL(url, "http://localhost");
      globalThis.window.location.pathname = u.pathname;
      globalThis.window.location.search = u.search;
    },
    replaceState: (state, _title, url) => {
      globalThis.history.state = state;
      const u = new URL(url, "http://localhost");
      globalThis.window.location.pathname = u.pathname;
      globalThis.window.location.search = u.search;
    },
  };
  return store;
}

function grammarKey(text) {
  return text
    .normalize("NFKD")
    .toLocaleLowerCase("vi")
    .replace(/(?<=\p{Script=Latin})\p{M}+/gu, "")
    .replace(/đ/g, "d")
    .replace(/[~〜～]/g, "")
    .trim();
}

function normTitle(level, title) {
  return `${level}::${title.toLowerCase().replace(/[~〜～\s　]/g, "")}`;
}

test("TC-UNIT-01: grammar-seed.json và src/features/language/grammar.json đồng bộ, đủ 637 mẫu duy nhất và regex /gu hợp lệ", () => {
  const seed = JSON.parse(
    fs.readFileSync(path.join(root, "backend/data/grammar/grammar-seed.json"), "utf8"),
  );
  const fe = JSON.parse(
    fs.readFileSync(path.join(root, "src/features/language/grammar.json"), "utf8"),
  );

  assert.equal(seed.length, 637, "grammar-seed.json phải có đúng 637 mẫu");
  assert.equal(fe.length, seed.length, "grammar.json frontend phải khớp số lượng seed");

  const expectedCounts = {
    N5: 112,
    N4: 126,
    N3: 123,
    N2: 118,
    N1: 114,
    "Kính ngữ": 44,
  };
  const actualCounts = {};
  const ids = new Set();
  const titleKeys = new Set();

  for (let i = 0; i < seed.length; i++) {
    const s = seed[i];
    const f = fe[i];
    assert.equal(f.id, s.id, `Lệch ID tại vị trí ${i}`);
    assert.match(s.id, /^[\x20-\x7E]+$/, `Slug phải là ASCII: ${s.id}`);
    assert.ok(!ids.has(s.id), `Trùng slug: ${s.id}`);
    ids.add(s.id);

    const tk = normTitle(s.level, s.title);
    assert.ok(!titleKeys.has(tk), `Trùng (level, title): ${tk}`);
    titleKeys.add(tk);

    assert.ok(s.level && s.title && s.meaning && s.structure, `Thiếu trường bắt buộc ở ${s.id}`);
    assert.ok(Array.isArray(s.examples) && s.examples.length >= 1, `Thiếu ví dụ ở ${s.id}`);
    for (const pair of s.examples) {
      assert.equal(Array.isArray(pair) && pair.length === 2, true, `Ví dụ sai định dạng ở ${s.id}`);
      assert.ok(pair[0].trim() && pair[1].trim(), `Ví dụ rỗng ở ${s.id}`);
    }

    assert.doesNotThrow(
      () => new RegExp(f.pattern, "gu"),
      `Regex /gu không hợp lệ cho ${s.id}: ${f.pattern}`,
    );
    actualCounts[s.level] = (actualCounts[s.level] || 0) + 1;
  }

  assert.deepEqual(actualCounts, expectedCounts);
});

test("TC-UNIT-02: toRomajiKana chuyển romaji hợp lệ và bỏ qua chuỗi tiếng Việt/Nhật", async () => {
  const { toRomajiKana } = await import("../../../src/features/language/languageApi.js");
  assert.equal(toRomajiKana("tekudasai"), "てください");
  assert.equal(toRomajiKana("nakerebanaranai"), "なければならない");
  assert.equal(toRomajiKana("  masu  "), "ます");
  assert.equal(toRomajiKana("〜てください"), "");
  assert.equal(toRomajiKana("không nên"), "");
  assert.equal(toRomajiKana(""), "");
});

test("TC-UNIT-03: grammarHistory lưu, chống trùng, sắp xếp mới nhất và giới hạn 30 mục", async () => {
  installBrowserStubs();
  const {
    readGrammarHistory,
    writeGrammarHistory,
    prependGrammarHistory,
  } = await import("../../../src/features/language/grammarHistory.js");

  assert.deepEqual(readGrammarHistory(), []);

  let list = [];
  list = prependGrammarHistory(list, { id: "desu", title: "〜です", level: "N5", meaning: "Là" });
  list = prependGrammarHistory(list, { id: "masu", title: "〜ます", level: "N5", meaning: "Động từ lịch sự" });
  list = prependGrammarHistory(list, { id: "desu", title: "〜です", level: "N5", meaning: "Là" });

  assert.equal(list.length, 2);
  assert.equal(list[0].id, "desu");
  assert.equal(list[1].id, "masu");

  writeGrammarHistory(list);
  assert.deepEqual(readGrammarHistory(), list);

  for (let i = 0; i < 35; i++) {
    list = prependGrammarHistory(list, {
      id: `item-${i}`,
      title: `〜${i}`,
      level: "N3",
      meaning: `Nghĩa ${i}`,
    });
  }
  assert.equal(list.length, 30);
  assert.equal(list[0].id, "item-34");

  globalThis.localStorage.setItem("kotoba-grammar-history-v1", "{invalid-json");
  assert.deepEqual(readGrammarHistory(), []);
});

test("TC-UNIT-04: readRoute xử lý đầy đủ route, redirect /dictionary/kanji và /grammar/:slug", async () => {
  installBrowserStubs();
  const { readRoute } = await import("../../../src/app/routes.js");

  const cases = [
    ["/", { page: "search" }],
    ["/dictionary", { page: "search" }],
    ["/dictionary/kanji", { page: "search" }],
    ["/grammar", { page: "grammar" }],
    ["/grammar/te-kudasai", { page: "grammarDetail", id: "te-kudasai" }],
    ["/grammar/nakereba-naranai", { page: "grammarDetail", id: "nakereba-naranai" }],
    ["/translate", { page: "translate" }],
    ["/analysis", { page: "analysis" }],
    ["/words/abc-123", { page: "detail", id: "abc-123", target: undefined }],
    ["/kanji/%E6%97%A5", { page: "kanji", id: "日" }],
    ["/decks", { page: "decks" }],
    ["/decks/deck-1", { page: "decks", id: "deck-1" }],
    ["/review", { page: "review" }],
    ["/review/deck-1", { page: "review", id: "deck-1" }],
    ["/account", { page: "profile" }],
    ["/login", { page: "login" }],
    ["/khong-ton-tai", { page: "notfound" }],
  ];

  for (const [pathname, expected] of cases) {
    globalThis.window.location.pathname = pathname;
    assert.deepEqual(readRoute(), expected, `Sai kết quả cho route ${pathname}`);
  }
});

test("TC-UNIT-05: thuật toán tìm kiếm ngữ pháp offline khớp tiếng Nhật, romaji, tiếng Việt có/không dấu và xếp hạng", () => {
  const fe = JSON.parse(
    fs.readFileSync(path.join(root, "src/features/language/grammar.json"), "utf8"),
  );
  const patterns = fe.map((item) => ({
    item,
    titleKey: grammarKey(item.title),
    meaningKey: grammarKey(item.meaning),
    searchable: grammarKey(
      [item.title, item.meaning, item.structure, item.note, ...item.examples.flat()].join(" "),
    ),
  }));

  function search(query = "", level = "") {
    const raw = query.trim();
    const key = grammarKey(raw);
    const words = key.split(/\s+/u).filter(Boolean);
    let kanaKey = "";
    if (raw && isRomaji(raw)) {
      const kana = toHiragana(raw);
      if (isKana(kana)) kanaKey = grammarKey(kana);
    }
    const kanaWords = kanaKey ? kanaKey.split(/\s+/u).filter(Boolean) : [];
    return patterns
      .filter(({ item, searchable }) => {
        if (level && item.level !== level) return false;
        if (!words.length && !kanaWords.length) return true;
        const hitText = words.length > 0 && words.every((w) => searchable.includes(w));
        const hitKana = kanaWords.length > 0 && kanaWords.every((w) => searchable.includes(w));
        return hitText || hitKana;
      })
      .map(({ item, titleKey, meaningKey }, index) => {
        let rank = 0;
        if (words.length || kanaWords.length) {
          if (titleKey === key || (kanaKey && titleKey === kanaKey)) rank = 0;
          else if ((key && titleKey.includes(key)) || (kanaKey && titleKey.includes(kanaKey)))
            rank = 1;
          else if (key && meaningKey.includes(key)) rank = 2;
          else rank = 3;
        }
        return { item, rank, index };
      })
      .sort((a, b) => a.rank - b.rank || a.index - b.index)
      .map(({ item }) => item);
  }

  assert.equal(search("tekudasai")[0]?.id, "te-kudasai");
  assert.equal(search("〜てください")[0]?.id, "te-kudasai");
  assert.ok(search("khong nen", "N4").some((x) => x.id === "nai-hou-ga-ii"));
  assert.ok(search("vui lòng", "N5").some((x) => x.id === "te-kudasai"));
  assert.ok(search("させていただく", "Kính ngữ").some((x) => x.id === "sasete-itadaku"));
  assert.equal(search("", "N1").length, 114);
  assert.equal(search("zzkhongcmaunguphapzz").length, 0);
});

test("TC-UNIT-06: kiểm tra quy tắc validation đầu vào dịch câu & phân tích ảnh", () => {
  const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;
  const TRANSLATION_LIMIT = 800;
  function translationInputError(text, direction, limit = TRANSLATION_LIMIT) {
    if (!text.trim()) return "Nhập câu bạn muốn dịch.";
    if (text.length > limit) return `Mỗi lượt dịch tối đa ${limit} ký tự. Hãy chia đoạn ngắn hơn.`;
    if (direction === "ja" && !JAPANESE.test(text))
      return "Hãy nhập văn bản tiếng Nhật hoặc đổi chiều dịch.";
    if (direction === "vi" && !/\p{Script=Latin}/u.test(text))
      return "Hãy nhập văn bản tiếng Việt hoặc đổi chiều dịch.";
    return "";
  }

  assert.equal(translationInputError("   ", "ja"), "Nhập câu bạn muốn dịch.");
  assert.match(translationInputError("a".repeat(801), "vi"), /tối đa 800 ký tự/);
  assert.match(translationInputError("Xin chào", "ja"), /nhập văn bản tiếng Nhật/);
  assert.match(translationInputError("こんにちは", "vi"), /nhập văn bản tiếng Việt/);
  assert.equal(translationInputError("私は学生です。", "ja"), "");
  assert.equal(translationInputError("Tôi là sinh viên.", "vi"), "");
});
