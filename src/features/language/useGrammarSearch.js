import { useEffect, useState } from "react";
import { fetchGrammar } from "./languageApi";
import { findGrammar } from "./languageText";

const PAGE_SIZE = 10;

export function useGrammarSearch(query, level, retry = 0) {
  const term = query.trim();
  const active = Boolean(term || level);
  const identity = JSON.stringify([term, level]);
  const [cursor, setCursor] = useState(null);
  const [snapshot, setSnapshot] = useState(null);
  const page = cursor?.identity === identity ? cursor.page : 1;
  const key = JSON.stringify([identity, page, retry]);

  useEffect(() => {
    if (!active) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await fetchGrammar({
          q: term,
          level,
          page,
          pageSize: PAGE_SIZE,
          signal: abort.signal,
        });
        if (!abort.signal.aborted) {
          setSnapshot({
            key,
            total: result.total,
            pageSize: result.pageSize,
            results: result.items,
            offline: false,
          });
        }
      } catch (err) {
        if (err.name === "AbortError" || abort.signal.aborted) return;
        const all = findGrammar(term, level);
        const start = (page - 1) * PAGE_SIZE;
        setSnapshot({
          key,
          total: all.length,
          pageSize: PAGE_SIZE,
          results: all.slice(start, start + PAGE_SIZE),
          offline: true,
        });
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [active, term, level, page, key]);

  const current = active && snapshot?.key === key ? snapshot : null;
  return {
    active,
    results: current?.results ?? [],
    total: current?.total ?? 0,
    page,
    pageCount: Math.ceil((current?.total ?? 0) / (current?.pageSize ?? PAGE_SIZE)),
    busy: active && !current,
    offline: current?.offline ?? false,
    setPage: (next) => setCursor({ identity, page: next }),
  };
}
