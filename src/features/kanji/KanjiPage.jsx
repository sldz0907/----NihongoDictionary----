import { useEffect, useState } from "react";
import { api } from "../dictionary/dictionaryApi";
import "../dictionary/DatabaseEntryPage.css";

export default function KanjiPage({ character, go }) {
  const [state, setState] = useState(null);
  const [retry, setRetry] = useState(0);
  const current =
    state?.character === character && state?.retry === retry ? state : null;
  useEffect(() => {
    const controller = new AbortController();
    api
      .kanji(character, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ character, retry, data });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setState({ character, retry, error });
      });
    return () => controller.abort();
  }, [character, retry]);
  const k = current?.data;
  const origin = new URLSearchParams(location.search).get("from");
  return (
    <section className="db-entry">
      <button
        className="back-link"
        onClick={() => (origin ? go("detail", origin) : go("search"))}
      >
        ← {origin ? "Quay lại mục từ" : "Quay lại tra cứu"}
      </button>
      {!current && <p role="status">Đang tải chữ Hán…</p>}
      {current?.error && (
        <div className="notice error" role="alert">
          {current.error.message}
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
      {k && (
        <>
          <header className="panel db-entry-header kanji-hero-panel">
            <div className="kanji-glyph-box">
              <h1 lang="ja">{k.character}</h1>
            </div>
            <div className="kanji-hero-info">
              <p className="kanji-hanviet-line">
                <span className="db-entry-han-viet">
                  {k.hanViet || "Chưa có âm Hán–Việt"}
                </span>
              </p>
              <p className="kanji-meaning-lead">
                {k.meaningsVi.length
                  ? k.meaningsVi.join("; ")
                  : "Chưa có bản dịch tiếng Việt"}
              </p>
            </div>
          </header>
          <section className="panel kanji-detail-panel">
            <div className="kanji-detail-block">
              <h2>Cách đọc</h2>
              <div className="kanji-readings-grid">
                <p>
                  <span>Âm On</span>
                  <strong lang="ja">{k.onReadings.join("・") || "Chưa có"}</strong>
                </p>
                <p>
                  <span>Âm Kun</span>
                  <strong lang="ja">{k.kunReadings.join("・") || "Chưa có"}</strong>
                </p>
                <p>
                  <span>Số nét</span>
                  <strong>{k.strokeCount ?? "Chưa có"}</strong>
                </p>
              </div>
            </div>
            <div className="kanji-detail-block">
              <h2>Một số từ chứa chữ này</h2>
              <div className="db-related">
                {k.words.map((w) => (
                  <button
                    className="chip"
                    key={`${w.entryId}:${w.headword}`}
                    lang="ja"
                    onClick={() => go("detail", w.entryId)}
                  >
                    {w.headword}
                    {w.reading && w.reading !== w.headword
                      ? `（${w.reading}）`
                      : ""}
                  </button>
                ))}
              </div>
              {!k.words.length && <p className="muted">Chưa có mục từ liên kết.</p>}
            </div>
          </section>
        </>
      )}
    </section>
  );
}
