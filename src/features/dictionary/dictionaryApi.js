import { isKana, isRomaji, toHiragana } from "wanakana";
import { request, authPost } from "../../shared/apiClient";

function entrySearch(q, direction, page, pageSize, signal, suggest = false) {
  let keyword = q;
  const params = new URLSearchParams({
    direction: direction === "vi" ? "vi-ja" : "ja-vi",
    page,
    pageSize,
  });
  if (suggest) params.set("suggest", "true");

  if (direction === "ja" && isRomaji(q)) {
    const kana = toHiragana(q);
    const prefix = suggest ? kana.replace(/[a-z]+$/i, "") : kana;
    if (isKana(prefix)) {
      keyword = prefix;
      if (prefix !== kana) {
        // Complete the last syllable so "taber" only matches たべら, たべり, etc.
        const completions = [..."aiueo"]
          .map((vowel) => toHiragana(q + vowel))
          .filter(
            (candidate) => isKana(candidate) && candidate.startsWith(prefix),
          );
        if (!completions.length) return Promise.resolve({ items: [] });
        for (const candidate of new Set(completions))
          params.append("completion", candidate);
      }
    } else if (suggest) return Promise.resolve({ items: [] });
  }

  params.set("q", keyword);
  return request("/entries?" + params, { signal });
}

export const api = {
  search: (q, direction, page, signal) =>
    entrySearch(q, direction, page, 10, signal),
  wordSuggestions: (q, direction, signal) =>
    entrySearch(q, direction, 1, 6, signal, true),
  suggestedWords: (character, signal) =>
    request(
      "/entries?" +
        new URLSearchParams({
          q: character,
          direction: "ja-vi",
          page: 1,
          pageSize: 30,
        }),
      { signal },
    ),
  kanji: (character, signal) =>
    request(`/kanji/${encodeURIComponent(character)}`, { signal }),
  entry: (id, signal) =>
    request(`/entries/${encodeURIComponent(id)}`, { signal }),
  preview: (id, senseId, selection, signal) => {
    const query = new URLSearchParams(
      Object.entries(selection ?? {}).filter(([, value]) => value),
    );
    return request(
      `/entries/${encodeURIComponent(id)}/senses/${encodeURIComponent(senseId)}/card-preview?${query}`,
      { signal },
    );
  },
  history: (signal) => request("/history", { signal }),
  recordHistory: (id) => authPost(`/history/${encodeURIComponent(id)}`, {}),
  deleteHistory: (id) =>
    authPost(
      "/history" + (id ? "?entryId=" + encodeURIComponent(id) : ""),
      {},
      "DELETE",
    ),
};
