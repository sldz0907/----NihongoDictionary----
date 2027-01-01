import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { fetchGrammarById } from "./languageApi";
import { findGrammarById } from "./languageText";
import {
  readGrammarHistory,
  writeGrammarHistory,
  prependGrammarHistory,
} from "./grammarHistory";
import "../dictionary/DatabaseEntryPage.css";

export default function GrammarDetailPage({ slug, go, onPreview }) {
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState(null);
  const current =
    state?.slug === slug && state?.retry === retry ? state : null;

  useEffect(() => {
    const abort = new AbortController();
    fetchGrammarById(slug, abort.signal)
      .then((item) => {
        if (!abort.signal.aborted) setState({ slug, retry, item });
      })
      .catch((error) => {
        if (error.name === "AbortError" || abort.signal.aborted) return;
        const local = findGrammarById(slug);
        if (local) setState({ slug, retry, item: local });
        else setState({ slug, retry, error });
      });
    return () => abort.abort();
  }, [slug, retry]);

  const item = current?.item;

  useEffect(() => {
    if (!item) return;
    writeGrammarHistory(prependGrammarHistory(readGrammarHistory(), item));
  }, [item]);

  return (
    <div className="db-entry">
      <button className="back-link" onClick={() => go("grammar")}>
        ← Quay lại tra ngữ pháp
      </button>
      {!current && (
        <p className="notice" role="status">
          Đang tải chi tiết ngữ pháp…
        </p>
      )}
      {current?.error && (
        <div className="notice error" role="alert">
          {current.error.status === 404
            ? "Không tìm thấy mẫu ngữ pháp này."
            : current.error.message}
          {current.error.status !== 404 && (
            <button
              className="secondary"
              onClick={() => setRetry((n) => n + 1)}
            >
              Thử lại
            </button>
          )}
        </div>
      )}
      {item && (
        <article
          className="panel db-entry-card"
          aria-labelledby="db-entry-title"
        >
          <header className="db-entry-header">
            <div>
              <div className="grammar-detail-head-row">
                <span className="grammar-level">{item.level}</span>
                <h1 id="db-entry-title" lang="ja">
                  {item.title}
                </h1>
              </div>
              <p className="grammar-detail-meaning">{item.meaning}</p>
            </div>
            <button
              className="primary grammar-add-card-btn"
              onClick={() => onPreview(item)}
            >
              <Plus size={16} aria-hidden="true" />
              Thêm vào bộ thẻ
            </button>
          </header>

          <div className="db-entry-body">
            <section className="db-entry-section">
              <div className="grammar-detail-block">
                <h2>Cấu trúc</h2>
                <p className="grammar-structure-box">{item.structure}</p>
              </div>
              {item.note && (
                <div className="grammar-detail-block">
                  <h2>Giải thích & cách dùng</h2>
                  <p className="grammar-detail-note">{item.note}</p>
                </div>
              )}
              {(item.examples || []).length > 0 && (
                <div className="grammar-detail-block">
                  <h2>Ví dụ</h2>
                  <div className="db-examples">
                    {item.examples.map(([ja, vi]) => (
                      <div className="example-box db-example" key={ja}>
                        <p className="db-example-ja" lang="ja">
                          {ja}
                        </p>
                        {vi && <p className="db-example-translation">{vi}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <button
                className="secondary db-sense-preview"
                onClick={() => onPreview(item)}
              >
                Xem trước thẻ cho mẫu ngữ pháp này
              </button>
            </section>
          </div>
        </article>
      )}
    </div>
  );
}
