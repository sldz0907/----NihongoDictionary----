import { isKana, isRomaji, toHiragana } from "wanakana";
import grammar from "./grammar.json";

export const TRANSLATION_LIMIT = 800;
export const ANALYSIS_LIMIT = 2400;
export class LanguageError extends Error {}
export const JAPANESE =
  /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;
export const normalizeText = (text) =>
  text.normalize("NFKC").trim().replace(/\s+/gu, " ");

function grammarKey(text) {
  return text
    .normalize("NFKD")
    .toLocaleLowerCase("vi")
    .replace(/(?<=\p{Script=Latin})\p{M}+/gu, "")
    .replace(/đ/g, "d")
    .replace(/[~〜～]/g, "")
    .trim();
}

const patterns = grammar.map((item) => ({
  item,
  matcher: new RegExp(item.pattern, "gu"),
  titleKey: grammarKey(item.title),
  meaningKey: grammarKey(item.meaning),
  searchable: grammarKey(
    [
      item.title,
      item.meaning,
      item.structure,
      item.note,
      ...item.examples.flat(),
    ].join(" "),
  ),
}));

export function findGrammarById(slug) {
  return grammar.find((item) => item.id === slug) || null;
}

export function findGrammar(query = "", level = "") {
  const raw = query.trim();
  const key = grammarKey(raw);
  const words = key.split(/\s+/u).filter(Boolean);
  let kanaKey = "";
  if (raw && isRomaji(raw)) {
    const kana = toHiragana(raw);
    if (isKana(kana)) kanaKey = grammarKey(kana);
  }
  const kanaWords = kanaKey ? kanaKey.split(/\s+/u).filter(Boolean) : [];
  const matches = patterns
    .filter(({ item, searchable }) => {
      if (level && item.level !== level) return false;
      if (!words.length && !kanaWords.length) return true;
      const hitText =
        words.length > 0 && words.every((word) => searchable.includes(word));
      const hitKana =
        kanaWords.length > 0 &&
        kanaWords.every((word) => searchable.includes(word));
      return hitText || hitKana;
    })
    .map(({ item, titleKey, meaningKey }, index) => {
      let rank = 0;
      if (words.length || kanaWords.length) {
        if (titleKey === key || (kanaKey && titleKey === kanaKey)) rank = 0;
        else if (
          (key && titleKey.includes(key)) ||
          (kanaKey && titleKey.includes(kanaKey))
        )
          rank = 1;
        else if (key && meaningKey.includes(key)) rank = 2;
        else rank = 3;
      }
      return { item, rank, index };
    });
  matches.sort((a, b) => a.rank - b.rank || a.index - b.index);
  return matches.map(({ item }) => item);
}

export function grammarInText(text) {
  const normalized = text.normalize("NFKC");
  const matches = patterns.flatMap(({ item, matcher }) =>
    Array.from(normalized.matchAll(matcher), (match) => ({
      item,
      text: match[0],
      start: match.index,
      end: match.index + match[0].length,
    })),
  );
  matches.sort((a, b) => b.text.length - a.text.length || a.start - b.start);
  const accepted = [];
  for (const match of matches) {
    if (
      !accepted.some(
        (other) => match.start < other.end && other.start < match.end,
      )
    )
      accepted.push(match);
  }
  accepted.sort((a, b) => a.start - b.start);
  return [...new Map(accepted.map((match) => [match.item.id, match])).values()];
}

export function translationInputError(
  text,
  direction,
  limit = TRANSLATION_LIMIT,
) {
  if (!text.trim()) return "Nhập câu bạn muốn dịch.";
  if (text.length > limit)
    return `Mỗi lượt dịch tối đa ${limit} ký tự. Hãy chia đoạn ngắn hơn.`;
  if (direction === "ja" && !JAPANESE.test(text))
    return "Hãy nhập văn bản tiếng Nhật hoặc đổi chiều dịch.";
  if (direction === "vi" && !/\p{Script=Latin}/u.test(text))
    return "Hãy nhập văn bản tiếng Việt hoặc đổi chiều dịch.";
  return "";
}

export function splitSentences(text, direction) {
  const segmenter = new Intl.Segmenter(direction, { granularity: "sentence" });
  return text
    .trim()
    .split(/\r?\n/u)
    .flatMap((line) =>
      Array.from(segmenter.segment(line), ({ segment }) => segment.trim()),
    )
    .filter(Boolean);
}
