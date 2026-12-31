import { useRef, useState } from "react";
import { Camera, Languages } from "lucide-react";
import DictionaryTabs from "../dictionary/DictionaryTabs";
import TranslationResult from "./TranslationResult";
import {
  getTranslationMode,
  setTranslationMode,
  translateRemote,
} from "./languageApi";
import {
  TRANSLATION_LIMIT,
  JAPANESE,
  translationInputError,
} from "./languageText";

export default function TranslationPage({ go, initialDirection, initialText }) {
  const [direction, setDirection] = useState(() => {
    if (JAPANESE.test(initialText)) return "ja";
    if (/\p{Script=Latin}/u.test(initialText)) return "vi";
    return initialDirection;
  });
  const [translationMode, setModeState] = useState(() => getTranslationMode());
  const [text, setText] = useState(() =>
    initialText.slice(0, TRANSLATION_LIMIT),
  );
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const abortRef = useRef(null);

  function stop() {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
  }

  function changeDirection(next) {
    if (next === direction) return;
    if (items?.every((item) => item.text))
      setText(
        items
          .map((item) => item.text)
          .join("\n")
          .slice(0, TRANSLATION_LIMIT),
      );
    setDirection(next);
    setItems(null);
    setError("");
  }

  function changeMode(next) {
    if (next === translationMode) return;
    setModeState(setTranslationMode(next));
    setItems(null);
    setError("");
  }

  async function translate(event) {
    event.preventDefault();
    const issue = translationInputError(text, direction);
    setError(issue);
    setItems(null);
    if (issue || busy) return;
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      setItems(
        await translateRemote({
          text,
          direction,
          mode: translationMode,
          signal: controller.signal,
        }),
      );
    } catch (failure) {
      if (failure.name !== "AbortError") setError(failure.message);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setBusy(false);
    }
  }

  return (
    <div className="dictionary-page language-page">
      <h1>Dịch câu</h1>
      <DictionaryTabs go={go} active="translate" />
      <div className="language-grid">
        <form className="panel language-panel" onSubmit={translate}>
          <div className="language-controls-row">
            <div
              className="language-directions"
              role="group"
              aria-label="Chiều dịch"
            >
              <button
                type="button"
                disabled={busy}
                onClick={() => changeDirection("ja")}
                aria-pressed={direction === "ja"}
              >
                Nhật → Việt
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => changeDirection("vi")}
                aria-pressed={direction === "vi"}
              >
                Việt → Nhật
              </button>
            </div>
            <div
              className="translation-mode-toggle"
              role="group"
              aria-label="Chế độ dịch"
            >
              <button
                type="button"
                disabled={busy}
                onClick={() => changeMode("auto")}
                aria-pressed={translationMode === "auto"}
                title="Ưu tiên dịch theo ngữ cảnh, tự động chuyển về máy khi cần"
              >
                Tự động
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => changeMode("local")}
                aria-pressed={translationMode === "local"}
                title="Chỉ dùng mô hình chạy trực tiếp trên máy"
              >
                Local
              </button>
            </div>
          </div>
          <label htmlFor="translation-source">
            {direction === "ja" ? "Văn bản tiếng Nhật" : "Văn bản tiếng Việt"}
          </label>
          <textarea
            id="translation-source"
            lang={direction}
            rows={7}
            value={text}
            maxLength={TRANSLATION_LIMIT}
            readOnly={busy}
            onChange={(event) => {
              setText(event.target.value);
              setItems(null);
              setError("");
            }}
            placeholder={
              direction === "ja"
                ? "例　私は毎日日本語を勉強します。"
                : "Ví dụ　Tôi học tiếng Nhật mỗi ngày."
            }
          />
          <div className="language-actions">
            <button
              className="primary"
              disabled={busy || !text.trim()}
              type="submit"
            >
              <Languages size={17} /> Dịch
            </button>
            {busy && (
              <button className="secondary" type="button" onClick={stop}>
                Dừng dịch
              </button>
            )}
            <span className="language-count small muted">
              {text.length}/{TRANSLATION_LIMIT}
            </span>
          </div>
        </form>
        <section
          className="panel language-panel"
          aria-labelledby="translation-result-title"
        >
          <h2 id="translation-result-title">
            {direction === "ja" ? "Bản dịch tiếng Việt" : "Bản dịch tiếng Nhật"}
          </h2>
          {error && (
            <p className="notice error" role="alert">
              {error}
            </p>
          )}
          {busy && (
            <p className="notice" role="status">
              Đang dịch…
            </p>
          )}
          {items && <TranslationResult items={items} direction={direction} />}
          {!items && !busy && !error && (
            <p className="muted">Bản dịch sẽ hiện ở đây.</p>
          )}
        </section>
      </div>
      <button
        className="secondary language-photo-link"
        onClick={() => go("analysis")}
      >
        <Camera size={17} /> Dịch từ ảnh
      </button>
    </div>
  );
}
