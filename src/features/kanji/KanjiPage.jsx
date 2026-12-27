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
          <header className="panel db-entry-header">
            <h1 lang="ja">{k.character}</h1>
            <p>
              <b>Âm Hán–Việt</b> · {k.hanViet || "Chưa có âm Hán–Việt"}
            </p>
            <p>
              {k.meaningsVi.length
                ? k.meaningsVi.join("; ")
                : "Chưa có bản dịch tiếng Việt"}
            </p>
          </header>
          <section className="panel">
            <h2>Cách đọc</h2>
            <p>
              Âm On ·{" "}
              <span lang="ja">{k.onReadings.join("・") || "Chưa có"}</span>
            </p>
            <p>
              Âm Kun ·{" "}
              <span lang="ja">{k.kunReadings.join("・") || "Chưa có"}</span>
            </p>
            <p>Số nét · {k.strokeCount ?? "Chưa có"}</p>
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
            {!k.words.length && <p>Chưa có mục từ liên kết.</p>}
          </section>
        </>
      )}
    </section>
  );
}
