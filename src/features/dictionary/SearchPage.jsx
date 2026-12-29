import { useEffect, useState } from "react";
import { Search, Pencil, Plus } from "lucide-react";
import DictionarySearchField from "./DictionarySearchField";
import DictionaryTabs from "./DictionaryTabs";
import SearchHistory from "./SearchHistory";
import { api } from "./dictionaryApi";
import { readHistory, writeHistory, prependHistory } from "./guestHistory";
import "./SearchPage.css";

export default function SearchPage({
  mode,
  query,
  setQuery,
  direction,
  setDirection,
  search,
  onRetry,
  go,
  onPreview,
  onDraw,
  userId,
  historyReady,
}) {
  const [entries, setEntries] = useState([]),
    [historyError, setHistoryError] = useState("");
  const [panel, setPanel] = useState(query.trim() ? "results" : "history");
  useEffect(() => {
    setPanel(query.trim() ? "results" : "history");
  }, [query]);
  useEffect(() => {
    const c = new AbortController();
    setEntries([]);
    setHistoryError("");
    if (!historyReady || mode !== "search") return () => c.abort();
    if (!userId) {
      setEntries(readHistory().filter((e) => e.kind === "word"));
      return () => c.abort();
    }
    api
      .history(c.signal)
      .then((items) => {
        if (!c.signal.aborted) setEntries(items);
      })
      .catch(() => {
        if (!c.signal.aborted)
          setHistoryError("Chưa tải được lịch sử. Hãy tải lại trang.");
      });
    return () => c.abort();
  }, [userId, historyReady, mode]);
  async function remove(key) {
    try {
      if (userId) await api.deleteHistory(key?.replace(/^word:/, ""));
      const next = key ? entries.filter((e) => e.key !== key) : [];
      if (!userId) writeHistory(next);
      setEntries(next);
      setHistoryError("");
    } catch {
      setHistoryError("Chưa xóa được lịch sử. Vui lòng thử lại.");
    }
  }
  function open(item) {
    if (!userId) {
      const next = prependHistory(entries, item);
      setEntries(next);
      writeHistory(next);
    }
    go("detail", item.id);
  }
  const hasQuery = !!query.trim();
  return (
    <div className="dictionary-page" data-mobile-panel={panel}>
      <h1>Tra từ điển</h1>
      <DictionaryTabs active={mode} go={go} />
      {mode === "kanjiLookup" ? (
        <section className="panel kanji-lookup-panel">
          <h2>Tra Hán tự</h2>
          <form
            className="kanji-lookup-form"
            onSubmit={(e) => {
              e.preventDefault();
              const char = new FormData(e.currentTarget)
                .get("character")
                ?.trim();
              if (char && [...char].length === 1) go("kanji", char);
            }}
          >
            <label className="kanji-lookup-input-wrap">
              <span>Chữ Hán</span>
              <input
                aria-label="Chữ Hán cần tra"
                name="character"
                required
                maxLength={2}
                placeholder="例：日"
              />
            </label>
            <div className="kanji-lookup-actions">
              <button className="primary">Xem chữ Hán</button>
              <button type="button" className="secondary" onClick={onDraw}>
                <Pencil size={15} />
                Vẽ Kanji
              </button>
            </div>
          </form>
        </section>
      ) : (
        <>
          <div className="search-panel">
            <div className="search-tabs" role="group" aria-label="Chiều tra">
              <button
                className={direction === "ja" ? "selected" : ""}
                aria-pressed={direction === "ja"}
                onClick={() => {
                  setDirection("ja");
                  setQuery("");
                }}
              >
                Nhật sang Việt
              </button>
              <button
                className={direction === "vi" ? "selected" : ""}
                aria-pressed={direction === "vi"}
                onClick={() => {
                  setDirection("vi");
                  setQuery("");
                }}
              >
                Việt sang Nhật
              </button>
              <button className="draw-button" onClick={onDraw}>
                <Pencil size={15} /> Vẽ Kanji
              </button>
            </div>
            <DictionarySearchField
              key={direction}
              query={query}
              direction={direction}
              onChange={setQuery}
              onSearch={() => {
                setPanel("results");
                onRetry();
              }}
              onSelect={(id, target) => go("detail", id, target)}
            />
          </div>
          <p className="small muted">
            Tra theo chữ Nhật, cách đọc hoặc nghĩa tiếng Việt.
          </p>
          <div
            className="dictionary-mobile-tabs"
            role="group"
            aria-label="Nội dung từ điển"
          >
            <button
              aria-pressed={panel === "results"}
              onClick={() => setPanel("results")}
            >
              Kết quả
            </button>
            <button
              aria-pressed={panel === "history"}
              onClick={() => setPanel("history")}
            >
              Lịch sử{entries.length ? ` (${entries.length})` : ""}
            </button>
          </div>
          <div className="dictionary-grid">
            <section
              className="dictionary-results"
              id="dictionary-results"
              aria-labelledby="results-heading"
            >
              <div className="dictionary-section-head">
                <h2 id="results-heading">Kết quả tra từ</h2>
              </div>
              {!hasQuery ? (
                <p className="history-empty">
                  {direction === "vi"
                    ? "Nhập nghĩa tiếng Việt để tìm từ tiếng Nhật."
                    : "Nhập từ tiếng Nhật để tra nghĩa."}
                </p>
              ) : search.busy ? (
                <p role="status" className="notice">
                  Đang tìm từ…
                </p>
              ) : search.error ? (
                <div role="alert" className="notice error">
                  {search.error}
                  <button className="secondary" onClick={onRetry}>
                    Thử lại
                  </button>
                </div>
              ) : (
                <div className="word-list">
                  {search.results.map((w) => (
                    <article className="word-card" key={w.id}>
                      <button
                        className="word-open"
                        onClick={() =>
                          go("detail", w.id, {
                            headword: w.word,
                            reading: w.reading,
                            senseId: w.senseIds?.[0],
                          })
                        }
                      >
                        <div className="word-line">
                          <span className="japanese" lang="ja">
                            {w.word}
                          </span>
                          <span className="word-reading" lang="ja">
                            {w.reading}
                          </span>
                        </div>
                        <p className="word-meaning">{w.meaning}</p>
                      </button>
                      <button
                        className="save-word"
                        aria-label={`Xem trước thẻ ${w.word}`}
                        onClick={() => onPreview(w.id, w.senseIds?.[0])}
                      >
                        <Plus size={19} />
                      </button>
                    </article>
                  ))}
                </div>
              )}
              {hasQuery &&
                !search.busy &&
                !search.error &&
                !search.results.length && (
                  <div className="history-empty">
                    <h3>
                      {direction === "vi"
                        ? "Chưa tìm thấy nghĩa tiếng Việt này"
                        : "Chưa tìm thấy từ này"}
                    </h3>
                    <p>
                      {direction === "vi"
                        ? "Thử một từ khóa khác hoặc tra từ gốc theo chiều Nhật sang Việt."
                        : "Hãy kiểm tra cách viết hoặc thử từ khóa khác."}
                    </p>
                    <button
                      className="text-button"
                      onClick={() => go("translate")}
                    >
                      Mở dịch câu
                    </button>
                  </div>
                )}
              {!search.busy && !search.error && search.pageCount > 1 && (
                <nav
                  className="dictionary-pagination"
                  aria-label="Phân trang kết quả"
                >
                  <button
                    className="secondary"
                    disabled={search.page <= 1}
                    onClick={() => search.setPage(search.page - 1)}
                  >
                    Trang trước
                  </button>
                  <span>
                    Trang {search.page}/{search.pageCount} · {search.total} mục
                  </span>
                  <button
                    className="secondary"
                    disabled={search.page >= search.pageCount}
                    onClick={() => search.setPage(search.page + 1)}
                  >
                    Trang sau
                  </button>
                </nav>
              )}
            </section>
            <SearchHistory
              entries={entries}
              onOpen={open}
              onClear={() => remove()}
              onRemove={remove}
            />
          </div>
          {historyError && (
            <p className="notice error" role="alert">
              {historyError}
            </p>
          )}
        </>
      )}
    </div>
  );
}
