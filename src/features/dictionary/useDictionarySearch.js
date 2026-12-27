import { useEffect, useState } from "react";
import { api } from "./dictionaryApi";

export function useDictionarySearch(query, direction, retry) {
  const term = query.trim(),
    identity = JSON.stringify([term, direction]);
  const [cursor, setCursor] = useState(null),
    [snapshot, setSnapshot] = useState(null);
  const page = cursor?.identity === identity ? cursor.page : 1;
  const key = JSON.stringify([identity, page, retry]);
  useEffect(() => {
    if (!term) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await api.search(term, direction, page, abort.signal);
        if (!abort.signal.aborted)
          setSnapshot({
            key,
            total: result.total,
            pageSize: result.pageSize,
            results: result.items.map((w) => ({
              id: w.entryId,
              word: w.headword,
              reading: w.reading,
              meaning: w.summaryVi || "Chưa có bản dịch tiếng Việt",
              senseIds: w.matchedSenseIds,
            })),
          });
      } catch (e) {
        if (!abort.signal.aborted) setSnapshot({ key, error: e.message });
      }
    }, 220);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [term, direction, page, key]);
  const current = term && snapshot?.key === key ? snapshot : null;
  return {
    results: current?.results ?? [],
    error: current?.error ?? "",
    busy: !!term && !current,
    page,
    pageCount: Math.ceil((current?.total ?? 0) / (current?.pageSize ?? 10)),
    total: current?.total ?? 0,
    setPage: (next) => setCursor({ identity, page: next }),
  };
}
