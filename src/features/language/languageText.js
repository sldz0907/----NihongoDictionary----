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

export function findGrammar(query, level) {
  const words = grammarKey(query).split(/\s+/u).filter(Boolean);
  return patterns
    .filter(
      ({ item, searchable }) =>
        (!level || item.level === level) &&
        words.every((word) => searchable.includes(word)),
    )
    .map(({ item }) => item);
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
