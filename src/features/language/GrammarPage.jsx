import { useEffect, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import DictionaryTabs from "../dictionary/DictionaryTabs";
import { fetchGrammar } from "./languageApi";
import { findGrammar } from "./languageText";

export default function GrammarPage({ go }) {
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState("");
  const [items, setItems] = useState(() => findGrammar("", ""));
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const remote = await fetchGrammar({
          q: query,
          level,
          signal: controller.signal,
        });
        setItems(remote);
      } catch (err) {
        if (err.name === "AbortError") return;
        setItems(findGrammar(query, level));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, level]);

  return (
    <div className="dictionary-page language-page">
      <h1>Tra ngữ pháp</h1>
      <DictionaryTabs go={go} active="grammar" />
      <div className="panel grammar-search">
        <label>
          <span>Mẫu ngữ pháp hoặc nghĩa</span>
          <span className="language-search-field">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              value={query}
              maxLength={100}
              placeholder="Ví dụ てください, vui lòng"
              onChange={(event) => setQuery(event.target.value)}
            />
          </span>
        </label>
        <label>
          <span>Cấp độ hoặc nhóm</span>
          <select
            value={level}
            onChange={(event) => setLevel(event.target.value)}
          >
            <option value="">Tất cả</option>
            <option value="N5">N5</option>
            <option value="N4">N4</option>
            <option value="N3">N3</option>
            <option value="N2">N2</option>
            <option value="N1">N1</option>
            <option value="Kính ngữ">Kính ngữ</option>
          </select>
        </label>
      </div>
      <p className="muted small" role="status">
        {loading ? "Đang tìm…" : `${items.length} mẫu ngữ pháp`}
      </p>
      <div className="grammar-list">
        {items.map((item) => (
          <details className="grammar-entry" key={item.id}>
            <summary>
              <span className="grammar-level">{item.level}</span>
              <span className="grammar-name">
                <strong lang="ja">{item.title}</strong>
                <span>{item.meaning}</span>
              </span>
              <ChevronDown size={17} aria-hidden="true" />
            </summary>
            <div className="grammar-body">
              <p className="grammar-structure">{item.structure}</p>
              <p>{item.note}</p>
              {(item.examples || []).map(([ja, vi]) => (
                <div key={ja} className="grammar-example">
                  <p lang="ja">{ja}</p>
                  <p>{vi}</p>
                </div>
              ))}
            </div>
          </details>
        ))}
        {!loading && !items.length && (
          <p className="notice">
            Chưa tìm thấy mẫu phù hợp. Hãy thử từ khóa khác.
          </p>
        )}
      </div>
    </div>
  );
}
