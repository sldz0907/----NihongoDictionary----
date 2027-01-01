const KEY = "kotoba-grammar-history-v1";
const LIMIT = 30;

export function readGrammarHistory() {
  try {
    const items = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(items)
      ? items
          .filter(
            (item) =>
              item &&
              typeof item.id === "string" &&
              typeof item.title === "string",
          )
          .slice(0, LIMIT)
      : [];
  } catch {
    return [];
  }
}

export function writeGrammarHistory(items) {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    // Ignore storage errors in restricted browsing modes.
  }
}

export function prependGrammarHistory(items, grammar) {
  if (!grammar?.id || !grammar?.title) return items;
  const entry = {
    id: grammar.id,
    title: grammar.title,
    level: grammar.level || "",
    meaning: grammar.meaning || "",
  };
  return [entry, ...items.filter((old) => old.id !== entry.id)].slice(
    0,
    LIMIT,
  );
}
