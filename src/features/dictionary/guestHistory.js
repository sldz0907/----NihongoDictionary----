const KEY = "kotoba-jmdict-history-v2";
const LIMIT = 30;

export function readHistory() {
  try {
    const items = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(items)
      ? items
          .filter(
            (item) =>
              item &&
              typeof item.key === "string" &&
              typeof item.label === "string" &&
              (item.kind === "word"
                ? typeof item.id === "string"
                : item.kind === "query" &&
                  ["ja", "vi"].includes(item.direction)),
          )
          .slice(0, LIMIT)
          .map((item) =>
            item.kind === "word" && item.detailLanguage !== "vi"
              ? { ...item, detail: "" }
              : item,
          )
      : [];
  } catch {
    return [];
  }
}

export function writeHistory(items) {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    // Keep the current session usable when browser storage is unavailable.
  }
}

export function prependHistory(items, item) {
  return [item, ...items.filter((old) => old.key !== item.key)].slice(0, LIMIT);
}
