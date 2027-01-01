import { useEffect, useState } from "react";
import { Clock, Plus } from "lucide-react";
import DictionaryTabs from "../dictionary/DictionaryTabs";
import GrammarSearchField from "./GrammarSearchField";
import { useGrammarSearch } from "./useGrammarSearch";
import {
  readGrammarHistory,
  writeGrammarHistory,
  prependGrammarHistory,
} from "./grammarHistory";
import "../dictionary/SearchPage.css";

const LEVELS = [
  ["", "Tất cả"],
  ["N5", "N5"],
  ["N4", "N4"],
  ["N3", "N3"],
  ["N2", "N2"],
  ["N1", "N1"],
  ["Kính ngữ", "Kính ngữ"],
];

const QUICK_SAMPLES = [
  "〜てください",
  "〜なければならない",
  "〜わけにはいかない",
  "〜にもかかわらず",
  "〜させていただく",
];

export default function GrammarPage({
  go,
  query,
  setQuery,
  level,
  setLevel,
  onPreview,
}) {
  const [retry, setRetry] = useState(0);
  const [history, setHistory] = useState(() => readGrammarHistory());
  const search = useGrammarSearch(query, level, retry);
  const hasFilter = Boolean(query.trim() || level);
  const [panel, setPanel] = useState(hasFilter ? "results" : "history");

  useEffect(() => {
    setPanel(hasFilter ? "results" : "history");
  }, [hasFilter]);

  function openGrammar(item) {
    const next = prependGrammarHistory(history, item);
    setHistory(next);
    writeGrammarHistory(next);
    go("grammarDetail", item.id);
  }

  function removeHistory(id) {
    const next = id ? history.filter((item) => item.id !== id) : [];
    setHistory(next);
    writeGrammarHistory(next);
  }

  return (
    <div className="dictionary-page language-page" data-mobile-panel={panel}>
      <h1>Tra ngữ pháp</h1>
      <DictionaryTabs go={go} active="grammar" />
      <div className="search-panel">
        <div
          className="search-tabs grammar-level-tabs"
          role="group"
          aria-label="Cấp độ hoặc nhóm"
        >
          {LEVELS.map(([value, label]) => (
            <button
              key={value || "all"}
              className={level === value ? "selected" : ""}
              aria-pressed={level === value}
              onClick={() => setLevel(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <GrammarSearchField
          query={query}
          level={level}
          onChange={setQuery}
          onSearch={() => {
            setPanel("results");
            setRetry((n) => n + 1);
          }}
          onSelect={openGrammar}
        />
      </div>
      <p className="small muted">
        Tra theo mẫu tiếng Nhật, romaji hoặc nghĩa tiếng Việt.
      </p>
      <div
        className="dictionary-mobile-tabs"
        role="group"
        aria-label="Nội dung tra ngữ pháp"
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
          Lịch sử{history.length ? ` (${history.length})` : ""}
        </button>
      </div>
      <div className="dictionary-grid">
        <section
          className="dictionary-results"
          id="grammar-results"
          aria-labelledby="grammar-results-heading"
        >
          <div className="dictionary-section-head">
            <h2 id="grammar-results-heading">Kết quả tra ngữ pháp</h2>
            {hasFilter && !search.busy && (
              <span className="muted small">
                {search.total} mẫu
              </span>
            )}
          </div>
          {!hasFilter ? (
            <div className="history-empty">
              <p>
                Nhập mẫu ngữ pháp, romaji hoặc nghĩa tiếng Việt để tra cứu, hoặc
                chọn cấp độ N5–N1, Kính ngữ ở trên.
              </p>
              <div className="grammar-quick-chips" aria-label="Gợi ý mẫu ngữ pháp">
                {QUICK_SAMPLES.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    className="chip"
                    lang="ja"
                    onClick={() => {
                      setLevel("");
                      setQuery(sample);
                    }}
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>
          ) : search.busy ? (
            <p role="status" className="notice">
              Đang tìm ngữ pháp…
            </p>
          ) : search.results.length > 0 ? (
            <div className="word-list">
              {search.results.map((item) => (
                <article className="word-card" key={item.id}>
                  <button
                    className="word-open"
                    onClick={() => openGrammar(item)}
                  >
                    <div className="word-line">
                      <span className="grammar-level">{item.level}</span>
                      <span className="japanese" lang="ja">
                        {item.title}
                      </span>
                    </div>
                    <p className="word-meaning">{item.meaning}</p>
                    {item.structure && (
                      <p className="grammar-card-structure">{item.structure}</p>
                    )}
                  </button>
                  <button
                    className="save-word"
                    aria-label={`Xem trước thẻ ${item.title}`}
                    onClick={() => onPreview(item)}
                  >
                    <Plus size={19} />
                  </button>
                </article>
              ))}
            </div>
          ) : (
            <div className="history-empty">
              <h3>Chưa tìm thấy mẫu ngữ pháp phù hợp</h3>
              <p>
                Hãy kiểm tra cách viết, thử romaji hoặc nghĩa tiếng Việt khác.
              </p>
              {level && (
                <button
                  className="text-button"
                  onClick={() => setLevel("")}
                >
                  Xem tất cả cấp độ
                </button>
              )}
            </div>
          )}
          {!search.busy && search.pageCount > 1 && (
            <nav
              className="dictionary-pagination"
              aria-label="Phân trang kết quả ngữ pháp"
            >
              <button
                className="secondary"
                disabled={search.page <= 1}
                onClick={() => search.setPage(search.page - 1)}
              >
                Trang trước
              </button>
              <span>
                Trang {search.page}/{search.pageCount} · {search.total} mẫu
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
        <aside
          className="dictionary-history"
          id="grammar-history"
          aria-labelledby="grammar-history-title"
        >
          <div className="dictionary-section-head">
            <h2 id="grammar-history-title">
              <Clock size={17} /> Lịch sử tra ngữ pháp
            </h2>
            {history.length > 0 && (
              <button
                className="history-clear"
                onClick={() => removeHistory()}
              >
                Xóa lịch sử
              </button>
            )}
          </div>
          {history.length ? (
            <ul className="history-list">
              {history.map((entry) => (
                <li key={entry.id}>
                  <button
                    className="history-item"
                    onClick={() => openGrammar(entry)}
                  >
                    <span className="history-text">
                      <span className="grammar-history-row">
                        <span className="grammar-level">{entry.level}</span>
                        <b lang="ja">{entry.title}</b>
                      </span>
                      <small>{entry.meaning}</small>
                    </span>
                  </button>
                  <button
                    className="history-remove"
                    aria-label={`Xóa ${entry.title} khỏi lịch sử`}
                    onClick={() => removeHistory(entry.id)}
                  >
                    Xóa
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="history-empty">
              Các mẫu ngữ pháp bạn đã mở sẽ xuất hiện ở đây.
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
