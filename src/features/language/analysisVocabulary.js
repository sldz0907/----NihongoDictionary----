const url = `${import.meta.env.BASE_URL}language/vocabulary.json`;
let vocabulary;

function loadVocabulary() {
  vocabulary ??= fetch(url, { signal: AbortSignal.timeout(12_000) })
    .then((response) => {
      if (!response.ok) throw new Error();
      return response.json();
    })
    .then((rows) => {
      const index = new Map();
      let longest = 0;
      for (const row of rows) {
        const [word, reading, meaning, forms, meaningLanguage] = Array.isArray(
          row,
        )
          ? row
          : [row.word, row.reading, row.meaning, row.forms ?? [], row.lang];
        const entry = { word, reading, meaning, meaningLanguage };
        index.set(word, entry);
        longest = Math.max(longest, word.length);
        for (const form of forms) {
          if (!index.has(form)) index.set(form, entry);
          longest = Math.max(longest, form.length);
        }
      }
      return { index, longest };
    })
    .catch(() => {
      vocabulary = undefined;
      throw new Error("Chưa tải được dữ liệu từ vựng. Hãy thử phân tích lại.");
    });
  return vocabulary;
}

export async function vocabularyInText(text) {
  const { index, longest } = await loadVocabulary();
  const chars = text.normalize("NFKC");
  const segments = new Intl.Segmenter("ja", { granularity: "word" }).segment(
    chars,
  );
  const boundaries = new Set([
    ...Array.from(segments, ({ index }) => index),
    chars.length,
  ]);
  const found = new Map();
  for (let start = 0; start < chars.length && found.size < 40; start++) {
    if (!boundaries.has(start)) continue;
    for (
      let end = Math.min(start + longest, chars.length);
      end > start;
      end--
    ) {
      if (!boundaries.has(end)) continue;
      const surface = chars.slice(start, end);
      const entry = index.get(surface);
      if (!entry) continue;
      if (!found.has(entry.word)) found.set(entry.word, { ...entry, surface });
      start = end - 1;
      break;
    }
  }
  return Array.from(found.values());
}
