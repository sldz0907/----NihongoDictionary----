import { JAPANESE } from "./languageText";

export const LATIN = /\p{Script=Latin}/u;
export const TOKEN =
  /(?:N[1-5](?!\p{L})|[-−+]?\d+(?:[.,]\d+)?(?:\s*°[CF]|[%％℃℉°])?)|\p{Script=Latin}[\p{Script=Latin}\p{M}'’-]*|./gu;
const QUANTITY = /^(?:N[1-5]|[-−+]?\d+(?:[.,]\d+)?(?:\s*°[CF]|[%％℃℉°])?)$/u;
const SENTENCE_END = /[。！？!?.][」』”）)]*$/u;
const CONTINUATION = /[、をがはでにのとへもやて]$/u;

function compactJapanese(value) {
  return value
    .trim()
    .replace(/^[\s、,;:：|•·–—]+|[\s|•·]+$/gu, "")
    .replace(
      /(?<=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}々])\s+(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}々。、！？\d])/gu,
      "",
    );
}

export function japaneseParts(line) {
  const parts = [];
  let fragment = "";
  let latinRuns = 0;
  let inLatin = false;
  function finish() {
    const source = compactJapanese(fragment);
    if (JAPANESE.test(source)) parts.push(source);
    fragment = "";
  }
  for (const token of line.normalize("NFC").match(TOKEN) ?? []) {
    if (LATIN.test(token) && !QUANTITY.test(token)) {
      if (!inLatin) latinRuns++;
      inLatin = true;
      finish();
    } else {
      if (JAPANESE.test(token)) inLatin = false;
      fragment += token;
    }
  }
  finish();
  return { parts, latinRuns };
}

export function extractJapanese(text) {
  return text
    .split(/\r?\n/u)
    .flatMap((line) => japaneseParts(line).parts)
    .join("\n");
}

export function joinPhotoRows(rows) {
  const paragraphs = [];
  let previous;
  let latinRuns = 0;
  for (const row of rows) {
    const groups = row.blocks.map(({ text, left }) => ({
      ...japaneseParts(text),
      left,
    }));
    const parts = groups.flatMap((item) =>
      item.parts.map((text) => ({ text, left: item.left })),
    );
    const excluded = groups.reduce((sum, item) => sum + item.latinRuns, 0);
    latinRuns += excluded + (row.ignoredLatin ?? 0);
    if (!parts.length) {
      previous = undefined;
      continue;
    }
    const height = row.bottom - row.top;
    const last = paragraphs.at(-1);
    const wraps =
      previous &&
      previous.single &&
      parts.length === 1 &&
      last &&
      (Array.from(last).length >= 7 || CONTINUATION.test(last)) &&
      !SENTENCE_END.test(last) &&
      row.top - previous.bottom <= height * 1.55 &&
      Math.abs(parts[0].left - previous.left) <= height * 2.4;
    if (wraps) paragraphs[paragraphs.length - 1] += parts[0].text;
    else paragraphs.push(...parts.map((part) => part.text));
    previous = {
      bottom: row.bottom,
      left: parts[0].left,
      single: parts.length === 1,
    };
  }
  return { text: paragraphs.join("\n"), latinRuns };
}
