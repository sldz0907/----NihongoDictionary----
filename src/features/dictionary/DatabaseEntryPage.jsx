import { useEffect, useState } from "react";
import { api } from "./dictionaryApi";
import "./DatabaseEntryPage.css";
import { readHistory, writeHistory, prependHistory } from "./guestHistory";

const relationLabels = {
  synonym: "đồng nghĩa",
  near: "gần nghĩa",
  related: "liên quan",
  antonym: "trái nghĩa",
};

const vietnamesePartsOfSpeech = new Set([
  "danh từ",
  "danh từ làm trạng ngữ",
  "danh từ hậu tố",
  "danh từ / động từ suru",
  "động từ",
  "động từ nhóm 1",
  "động từ nhóm 2",
  "động từ suru",
  "ngoại động từ",
  "nội động từ",
  "tính từ i",
  "tính từ na",
  "tính từ đuôi i",
  "tính từ đuôi na",
  "trạng từ",
  "cụm từ",
  "thán từ",
  "lượng từ",
  "trợ từ",
  "đại từ",
  "liên từ",
  "tiền tố",
  "hậu tố",
  "trợ động từ khẳng định",
]);

function readingsFor(entry, form) {
  if (form.kind === "reading") return [form];
  const readingIds = new Set(
    entry.formReadings
      .filter((pair) => pair.writtenFormId === form.id)
      .map((pair) => pair.readingFormId),
  );
  return entry.forms.filter((f) => readingIds.has(f.id));
}

function appliesToForm(entry, sense, form, readings) {
  const allows = (candidate) =>
    sense.applicableFormIds.includes(candidate.id) ||
    !entry.forms.some(
      (f) =>
        f.kind === candidate.kind && sense.applicableFormIds.includes(f.id),
    );
  return (form.kind === "reading" || allows(form)) && readings.some(allows);
}

function findTargetForm(choices, entry, target, sense) {
  const eligible = sense
    ? choices.filter((form) =>
        appliesToForm(entry, sense, form, readingsFor(entry, form)),
      )
    : choices;
  const forms = eligible.length ? eligible : choices;
  const hasReading = (form) =>
    target.reading &&
    readingsFor(entry, form).some((f) => f.text === target.reading);
  return (
    forms.find((f) => f.text === target.headword && hasReading(f)) ??
    forms.find((f) => f.text === target.headword) ??
    forms.find(hasReading) ??
    forms[0]
  );
}

export default function DatabaseEntryPage({
  id,
  go,
  onPreview,
  userId,
  historyReady,
  target,
}) {
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState(null);
  const [picked, setPicked] = useState(null);
  const current = state?.id === id && state?.retry === retry ? state : null;
  useEffect(() => {
    const abort = new AbortController();
    api
      .entry(id, abort.signal)
      .then((entry) => {
        if (!abort.signal.aborted) {
          setState({ id, retry, entry });
        }
      })
      .catch((error) => {
        if (!abort.signal.aborted) setState({ id, retry, error });
      });
    return () => abort.abort();
  }, [id, retry]);
  const entry = current?.entry;
  const [historyError, setHistoryError] = useState("");
  useEffect(() => {
    if (!entry || !historyReady) return;
    if (!userId) {
      const head =
        entry.forms.find((f) => f.kind === "written") ?? entry.forms[0];
      writeHistory(
        prependHistory(readHistory(), {
          key: `word:${id}`,
          id,
          kind: "word",
          label: head?.text || "Mục từ",
          detail:
            entry.senses
              .find((sense) => sense.glossesVi.length)
              ?.glossesVi.map((g) => g.text)
              .join("; ") || "Chưa có bản dịch tiếng Việt",
          detailLanguage: "vi",
        }),
      );
      return;
    }
    let active = true;
    api
      .recordHistory(id)
      .then(() => {
        if (active) setHistoryError("");
      })
      .catch(() => {
        if (active)
          setHistoryError(
            "Chưa đồng bộ được lịch sử với tài khoản. Bạn có thể mở lại trang để thử lại.",
          );
      });
    return () => {
      active = false;
    };
  }, [entry, id, userId, historyReady]);
  const written = entry?.forms.filter((f) => f.kind === "written") ?? [];
  const standalone = (entry?.forms ?? []).filter(
    (f) =>
      f.kind === "reading" &&
      !entry.formReadings.some((p) => p.readingFormId === f.id),
  );
  const choices = [...written, ...standalone];
  const matchedSense = target?.senseId
    ? entry?.senses.find((sense) => sense.id === target.senseId)
    : undefined;
  const selectedForm =
    picked?.id === id && picked.target === target
      ? choices.find((f) => f.id === picked.formId)
      : undefined;
  const defaultForm =
    entry && target
      ? findTargetForm(choices, entry, target, matchedSense)
      : choices[0];
  const chosen = selectedForm ?? defaultForm;
  const selectedId = chosen?.id;
  const writtenId = chosen?.kind === "written" ? chosen.id : undefined;
  const readings = chosen ? readingsFor(entry, chosen) : [];
  const applicable = chosen
    ? entry.senses.filter((sense) =>
        appliesToForm(entry, sense, chosen, readings),
      )
    : [];
  const senses =
    matchedSense && applicable.includes(matchedSense)
      ? [matchedSense, ...applicable.filter((sense) => sense !== matchedSense)]
      : applicable;
  const linked = entry?.kanji.filter((k) => k.formId === writtenId) ?? [];
  const kanji = [...(chosen?.text ?? "")].flatMap((character, position) =>
    /\p{Script=Han}/u.test(character)
      ? [
          linked.find((k) => k.position === position) ?? {
            character,
            position,
            hanViet: null,
            meaningsVi: [],
            onReadings: [],
            kunReadings: [],
          },
        ]
      : [],
  );
  const hanVietReadings = kanji.map((k) => k.hanViet?.split(" · ")[0].trim());
  const hanViet =
    kanji.length === [...(chosen?.text ?? "")].length &&
    hanVietReadings.every(Boolean)
      ? hanVietReadings.join(" ")
      : "";
  return (
    <div className="db-entry">
      {historyError && (
        <p className="notice" role="status">
          {historyError}
        </p>
      )}
      <button className="back-link" onClick={() => go("search")}>
        ← Quay lại kết quả
      </button>
      {!current && (
        <p className="notice" role="status">
          Đang tải chi tiết từ…
        </p>
      )}
      {current?.error && (
        <div className="notice error" role="alert">
          {current.error.status === 400 || current.error.status === 404
            ? "Mục từ không có trong bộ từ điển hiện tại."
            : current.error.message}
          {![400, 404].includes(current.error.status) && (
            <button
              className="secondary"
              onClick={() => setRetry((n) => n + 1)}
            >
              Thử lại
            </button>
          )}
        </div>
      )}
      {entry && (
        <article
          className="panel db-entry-card"
          aria-labelledby="db-entry-title"
        >
          <header className="db-entry-header">
            <div>
              <h1 id="db-entry-title" lang="ja">
                {chosen?.text ?? readings[0]?.text}
              </h1>
              {writtenId && (readings.length > 0 || hanViet) && (
                <p className="db-entry-reading">
                  {readings.length > 0 && (
                    <span lang="ja">
                      {readings.map((f) => f.text).join(" / ")}
                    </span>
                  )}
                  {hanViet && (
                    <span
                      className="db-entry-han-viet"
                      lang="vi"
                      title="Âm Hán–Việt"
                    >
                      {hanViet}
                    </span>
                  )}
                </p>
              )}
            </div>
            {choices.length > 1 && (
              <label className="db-entry-form">
                Dạng viết
                <select
                  value={selectedId}
                  onChange={(e) =>
                    setPicked({ id, target, formId: e.target.value })
                  }
                >
                  {choices.map((f) => (
                    <option lang="ja" key={f.id} value={f.id}>
                      {f.text}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </header>

          <div
            className={
              kanji.length ? "db-entry-body has-kanji" : "db-entry-body"
            }
          >
            <section
              className="db-entry-section"
              aria-labelledby="db-senses-title"
            >
              <h2 id="db-senses-title">Nghĩa và ví dụ</h2>
              {!senses.length && (
                <p className="db-entry-meta">
                  Chưa có nghĩa cho dạng viết hoặc cách đọc này.
                </p>
              )}
              {senses.map((s) => {
                const vietnamese = [
                  ...new Set(s.glossesVi.map((g) => g.text)),
                ].join("; ");
                const partOfSpeech = s.partOfSpeech.filter((label) =>
                  vietnamesePartsOfSpeech.has(
                    label.trim().toLocaleLowerCase("vi"),
                  ),
                );
                return (
                  <article className="db-sense" key={s.id}>
                    <h3>{vietnamese || "Chưa có bản dịch tiếng Việt"}</h3>
                    {s.metadata?.translationStatus === "translated" && (
                      <p className="db-entry-meta">Bản dịch chưa hiệu đính</p>
                    )}
                    {partOfSpeech.length > 0 && (
                      <p className="db-entry-meta">
                        {partOfSpeech.join(" · ")}
                      </p>
                    )}
                    {s.examples.length > 0 && (
                      <div className="db-examples">
                        {s.examples.map((ex) => (
                          <div className="example-box db-example" key={ex.id}>
                            <p className="db-example-ja" lang="ja">
                              {ex.japanese}
                            </p>
                            {ex.vietnamese && (
                              <p className="db-example-translation">
                                {ex.vietnamese}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                    {s.relations.length > 0 && (
                      <div className="db-related">
                        <strong>Từ liên quan</strong>
                        {s.relations.map((r) => (
                          <button
                            key={`${r.senseId}:${r.kind}:${r.sourceId}`}
                            className="chip"
                            onClick={() => go("detail", r.entryId)}
                          >
                            <span lang="ja">{r.headword}</span>
                            <span>
                              {relationLabels[r.kind] ?? relationLabels.related}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                    <button
                      className="secondary db-sense-preview"
                      onClick={() =>
                        onPreview(id, s.id, {
                          writtenFormId: writtenId,
                          readingFormId: writtenId ? undefined : selectedId,
                        })
                      }
                    >
                      Xem trước thẻ cho nghĩa này
                    </button>
                  </article>
                );
              })}
            </section>

            {kanji.length > 0 && (
              <aside
                className="db-entry-section db-entry-kanji"
                aria-labelledby="db-kanji-title"
              >
                <h2 id="db-kanji-title">Chữ Hán</h2>
                <ul className="db-kanji-list">
                  {kanji.map((k) => (
                    <li className="db-kanji-item" key={k.position}>
                      <button
                        className="db-kanji-button"
                        lang="ja"
                        aria-label={`Xem chữ Hán ${k.character}`}
                        onClick={() => go("kanji", k.character)}
                      >
                        {k.character}
                      </button>
                      <div className="db-kanji-info">
                        {k.hanViet && <strong>{k.hanViet}</strong>}
                        {k.meaningsVi.length > 0 && (
                          <p>{k.meaningsVi.join("; ")}</p>
                        )}
                        {k.onReadings.length > 0 && (
                          <p className="db-entry-meta">
                            Âm On{" "}
                            <span lang="ja">{k.onReadings.join("・")}</span>
                          </p>
                        )}
                        {k.kunReadings.length > 0 && (
                          <p className="db-entry-meta">
                            Âm Kun{" "}
                            <span lang="ja">{k.kunReadings.join("・")}</span>
                          </p>
                        )}
                        {k.strokeCount != null && (
                          <p className="db-entry-meta">{k.strokeCount} nét</p>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </aside>
            )}
          </div>
        </article>
      )}
    </div>
  );
}
