import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Camera,
  ImagePlus,
  RotateCw,
  ScanText,
  X,
} from "lucide-react";
import CameraCapture from "./CameraCapture";
import TranslationResult from "./TranslationResult";
import { IMAGE_TYPES, openAnalysisImage } from "./analysisImage";
import { vocabularyInText } from "./analysisVocabulary";
import { extractJapanese } from "./japaneseText";
import {
  AiUnavailableError,
  analyzeRemote,
  ocrRemote,
  USE_SERVER_LANGUAGE,
} from "./languageApi";
import { ANALYSIS_LIMIT, grammarInText } from "./languageText";
import { useLanguageWorker } from "./useLanguageWorker";

function MiniLookupPopover({ state, onClose }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ top: 0, left: 0, ready: false });

  useLayoutEffect(() => {
    if (!state || !ref.current) return;
    const card = ref.current;
    const cw = Math.min(360, window.innerWidth - 24);
    const ch = card.offsetHeight || 220;
    const rect = state.anchorRect;

    let left = rect.left + rect.width / 2 - cw / 2;
    left = Math.max(12, Math.min(left, window.innerWidth - cw - 12));

    let top = rect.bottom + 10;
    if (top + ch > window.innerHeight - 12 && rect.top - ch - 10 > 12) {
      top = rect.top - ch - 10;
    } else if (top + ch > window.innerHeight - 12) {
      top = Math.max(12, window.innerHeight - ch - 12);
    }
    setPos({ top, left, ready: true });
  }, [state]);

  useEffect(() => {
    if (!state) return;
    function onKey(e) {
      if (e.key === "Escape") onClose();
    }
    function onDown(e) {
      if (
        ref.current &&
        !ref.current.contains(e.target) &&
        !e.target.closest?.(".token-chip")
      ) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [state, onClose]);

  if (!state) return null;
  const { token, grammars } = state;
  const hasVocab = Boolean(token.meaningVi || token.entryId);
  const href = token.entryId
    ? `/entries/${token.entryId}`
    : `/dictionary?${new URLSearchParams({ q: token.headword || token.lemma || token.surface, direction: "ja" })}`;

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Tra cứu nhanh"
      className="mini-lookup-popover"
      style={{
        top: `${pos.top}px`,
        left: `${pos.left}px`,
        visibility: pos.ready ? "visible" : "hidden",
      }}
    >
      <div className="mini-lookup-head">
        <span className="mini-lookup-kicker">Tra cứu nhanh</span>
        <button
          type="button"
          className="mini-lookup-close"
          onClick={onClose}
          aria-label="Đóng"
        >
          <X size={16} />
        </button>
      </div>

      {hasVocab && (
        <div className="mini-lookup-section">
          <div className="mini-lookup-word-row">
            <strong className="mini-lookup-word" lang="ja">
              {token.headword || token.lemma || token.surface}
            </strong>
            {token.reading &&
              token.reading !== (token.headword || token.surface) && (
                <span className="mini-lookup-reading" lang="ja">
                  {token.reading}
                </span>
              )}
          </div>
          <div className="mini-lookup-badges">
            {token.hanViet && (
              <span className="mini-badge-hanviet">
                {token.hanViet.toUpperCase()}
              </span>
            )}
            {token.pos && <span className="mini-badge-pos">{token.pos}</span>}
          </div>
          {token.meaningVi && (
            <p className="mini-lookup-meaning">{token.meaningVi}</p>
          )}
          <a
            className="mini-lookup-link"
            href={href}
            target="_blank"
            rel="noopener noreferrer"
          >
            Mở chi tiết từ điển <ArrowRight size={14} aria-hidden="true" />
          </a>
        </div>
      )}

      {grammars.length > 0 && (
        <div className="mini-lookup-section mini-lookup-grammar-block">
          {grammars.map((gp) => (
            <div key={gp.id} className="mini-grammar-item">
              <div className="mini-lookup-word-row">
                <strong className="mini-grammar-title" lang="ja">
                  {gp.title}
                </strong>
                <span className="grammar-level">{gp.level}</span>
              </div>
              <p className="mini-lookup-meaning">{gp.meaning}</p>
              {gp.structure && (
                <p className="mini-grammar-structure">{gp.structure}</p>
              )}
              {gp.note && <p className="mini-grammar-note">{gp.note}</p>}
              {gp.examples?.[0] && (
                <div className="mini-grammar-example">
                  <p lang="ja">{gp.examples[0][0]}</p>
                  <p>{gp.examples[0][1]}</p>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function InteractiveSentence({ sentence, sentenceIndex, activeKey, onSelect }) {
  const grammarMap = new Map(
    (sentence.grammarSpans || []).map((gp) => [gp.id, gp]),
  );

  if (!sentence.tokens?.length) {
    return (
      <p className="reading-sentence" lang="ja">
        {sentence.text}
      </p>
    );
  }

  return (
    <p className="reading-sentence" lang="ja">
      {sentence.tokens.map((tok, idx) => {
        const key = `${sentenceIndex}-${idx}`;
        const hasVocab = Boolean(tok.meaningVi || tok.entryId);
        const grammars = (tok.grammarIds || [])
          .map((gid) => grammarMap.get(gid))
          .filter(Boolean);
        const hasGrammar = grammars.length > 0;
        const interactive = hasVocab || hasGrammar;

        const inner = tok.furigana ? (
          <ruby>
            {tok.surface}
            <rt>{tok.furigana}</rt>
          </ruby>
        ) : (
          tok.surface
        );

        if (!interactive) {
          return (
            <span key={key} className="token-plain">
              {inner}
            </span>
          );
        }

        const cls = [
          "token-chip",
          hasVocab && hasGrammar
            ? "token-both"
            : hasVocab
              ? "token-vocab"
              : "token-grammar",
          activeKey === key ? "is-selected" : "",
        ]
          .filter(Boolean)
          .join(" ");

        return (
          <button
            key={key}
            type="button"
            className={cls}
            aria-expanded={activeKey === key}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              onSelect(key, tok, grammars, rect);
            }}
          >
            {inner}
          </button>
        );
      })}
    </p>
  );
}

function LocalLookups({ grammar, vocabulary, vocabularyError }) {
  return (
    <div className="language-grid analysis-results">
      <section className="panel language-panel">
        <h2>Mẫu ngữ pháp</h2>
        {grammar.length ? (
          <ul className="analysis-matches">
            {grammar.map(({ item, text }) => (
              <li key={item.id}>
                <strong lang="ja">{item.title}</strong>{" "}
                <span className="grammar-level">{item.level}</span>
                <p>{item.meaning}</p>
                <p className="small muted">
                  {item.structure} · <span lang="ja">{text}</span>
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Chưa thấy mẫu nào trong kho ngữ pháp Kotoba.</p>
        )}
      </section>
      <section className="panel language-panel">
        <h2>Gợi ý từ vựng</h2>
        {vocabularyError && <p className="notice">{vocabularyError}</p>}
        {vocabulary.length ? (
          <ul className="analysis-matches">
            {vocabulary.map(({ word, reading, meaning, meaningLanguage }) => (
              <li key={word}>
                <a
                  href={`/dictionary?${new URLSearchParams({ q: word, direction: "ja" })}`}
                  lang="ja"
                >
                  {word}
                </a>
                {reading && reading !== word && (
                  <span className="small muted" lang="ja">
                    {" "}
                    {reading}
                  </span>
                )}
                <p lang={meaningLanguage}>{meaning}</p>
              </li>
            ))}
          </ul>
        ) : (
          !vocabularyError && <p className="muted">Chưa thấy mục từ phù hợp.</p>
        )}
      </section>
    </div>
  );
}

function AnalysisResults({ result }) {
  const [popover, setPopover] = useState(null);

  function handleSelect(key, token, grammars, anchorRect) {
    setPopover((prev) =>
      prev?.key === key ? null : { key, token, grammars, anchorRect },
    );
  }

  return (
    <>
      <section className="panel language-panel reading-results-panel">
        <div className="reading-results-header">
          <h2>Kết quả phân tích</h2>
          {result.remoteSentences?.length > 0 && (
            <div className="reading-legend" aria-hidden="true">
              <span>
                <i className="legend-dot dot-vocab" /> Từ vựng
              </span>
              <span>
                <i className="legend-dot dot-grammar" /> Ngữ pháp
              </span>
            </div>
          )}
        </div>

        {result.translationError ? (
          <p className="notice error">{result.translationError}</p>
        ) : result.remoteSentences?.length ? (
          <ol className="reading-list">
            {result.remoteSentences.map((sent, idx) => (
              <li key={idx} className="reading-item">
                <InteractiveSentence
                  sentence={sent}
                  sentenceIndex={idx}
                  activeKey={popover?.key}
                  onSelect={handleSelect}
                />
                {sent.translation && (
                  <p className="reading-translation" lang="vi">
                    {sent.translation}
                  </p>
                )}
              </li>
            ))}
          </ol>
        ) : (
          <TranslationResult
            items={result.translation}
            direction="ja"
            showSource
          />
        )}

        <MiniLookupPopover state={popover} onClose={() => setPopover(null)} />
      </section>
      {result.grammar && <LocalLookups {...result} />}
    </>
  );
}

export default function AnalysisPage({ go }) {
  const [image, setImage] = useState(null);
  const [openingImage, setOpeningImage] = useState(false);
  const [camera, setCamera] = useState(false);
  const [turns, setTurns] = useState(0);
  const [crop, setCrop] = useState(0);
  const [recognized, setRecognized] = useState(null);
  const [text, setText] = useState("");
  const [task, setTask] = useState("");
  const [imageError, setImageError] = useState("");
  const [textError, setTextError] = useState("");
  const [result, setResult] = useState(null);
  const upload = useRef(null);
  const nativeCapture = useRef(null);
  const sequence = useRef(0);
  const abortRef = useRef(null);
  const { run, cancel } = useLanguageWorker();

  useEffect(
    () => () => {
      sequence.current++;
      abortRef.current?.abort();
    },
    [],
  );
  useEffect(() => {
    if (image) return () => URL.revokeObjectURL(image.url);
  }, [image]);

  function stop() {
    sequence.current++;
    abortRef.current?.abort();
    abortRef.current = null;
    cancel();
    setTask("");
  }

  async function select(file) {
    if (!file) return;
    abortRef.current?.abort();
    cancel();
    const id = ++sequence.current;
    setTask("");
    setOpeningImage(true);
    setImageError("");
    try {
      const photo = await openAnalysisImage(file);
      if (id !== sequence.current) {
        URL.revokeObjectURL(photo.url);
        return;
      }
      setImage(photo);
      setTurns(0);
      setCrop(0);
      setText("");
      setRecognized(null);
      setTextError("");
      setResult(null);
    } catch (error) {
      if (id === sequence.current) setImageError(error.message);
    } finally {
      if (id === sequence.current) setOpeningImage(false);
    }
  }

  function chooseFile(event) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    void select(file);
  }

  function startCamera() {
    if (navigator.mediaDevices?.getUserMedia) setCamera(true);
    else nativeCapture.current?.click();
  }

  async function recognize() {
    if (!image || task || openingImage) return;
    const id = ++sequence.current;
    setTask("ocr");
    setImageError("");
    setTextError("");
    setRecognized(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      let output;
      if (USE_SERVER_LANGUAGE) {
        try {
          output = await ocrRemote({
            file: image.file,
            turns,
            crop: crop / 100,
            signal: controller.signal,
          });
        } catch (remoteErr) {
          if (!(remoteErr instanceof AiUnavailableError)) throw remoteErr;
        }
      }
      output ??= await run("ocr", {
        file: image.file,
        turns,
        crop: crop / 100,
      });
      if (id !== sequence.current) return;
      const japanese = extractJapanese(output.text);
      if (!japanese) {
        setImageError(
          output.latinRuns || output.ignoredNonJapaneseCount
            ? "Ảnh có chữ Latin. Chưa nhận diện được chữ tiếng Nhật trong vùng này."
            : "Chưa thấy chữ in tiếng Nhật trong vùng ảnh này.",
        );
        return;
      }
      setRecognized({
        latinRuns: output.latinRuns,
        review: output.review,
        limited: output.limited || japanese.length > ANALYSIS_LIMIT,
      });
      setText(japanese.slice(0, ANALYSIS_LIMIT));
      setResult(null);
    } catch (error) {
      if (id === sequence.current && error.name !== "AbortError")
        setImageError(error.message);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      if (id === sequence.current) setTask("");
    }
  }

  async function analyze(event) {
    event.preventDefault();
    if (task || openingImage) return;
    const japanese = extractJapanese(text);
    if (!japanese) {
      setTextError("Hãy nhập hoặc nhận diện văn bản tiếng Nhật để phân tích.");
      return;
    }
    const id = ++sequence.current;
    setTask("analysis");
    setTextError("");
    setResult(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      if (USE_SERVER_LANGUAGE) {
        try {
          const data = await analyzeRemote({
            text: japanese,
            signal: controller.signal,
          });
          if (id !== sequence.current) return;
          setResult({ remoteSentences: data.sentences || [], translation: [] });
          return;
        } catch (remoteErr) {
          if (!(remoteErr instanceof AiUnavailableError)) throw remoteErr;
        }
      }

      const grammar = grammarInText(japanese);
      const [translation, vocabulary] = await Promise.allSettled([
        run("translateDocument", { text: japanese }),
        vocabularyInText(japanese),
      ]);
      if (id !== sequence.current) return;
      setResult({
        remoteSentences: [],
        grammar,
        translation: translation.value ?? [],
        translationError: translation.reason?.message,
        vocabulary: vocabulary.value ?? [],
      });
    } catch (err) {
      if (id === sequence.current && err.name !== "AbortError") {
        setTextError(err.message);
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      if (id === sequence.current) setTask("");
    }
  }

  const rotated = turns % 2 === 1;
  const originalRatio = image ? image.width / image.height : 1;
  const ratio = rotated ? 1 / originalRatio : originalRatio;
  const busy = Boolean(task) || openingImage;

  return (
    <div className="dictionary-page language-page photo-analysis">
      <div className="page-title-row">
        <h1>Phân tích ảnh tiếng Nhật</h1>
        <button className="secondary" onClick={() => go("translate")}>
          Dịch câu
        </button>
      </div>
      <div className="language-grid">
        <section
          className="panel language-panel"
          aria-labelledby="analysis-image-title"
        >
          <h2 id="analysis-image-title">Ảnh cần đọc</h2>
          <div className="language-actions">
            <input
              hidden
              ref={upload}
              type="file"
              accept={IMAGE_TYPES}
              aria-label="Tệp ảnh"
              onChange={chooseFile}
            />
            <input
              hidden
              ref={nativeCapture}
              type="file"
              accept="image/*"
              capture="environment"
              aria-label="Ảnh từ camera"
              onChange={chooseFile}
            />
            <button
              className="primary"
              onClick={startCamera}
              disabled={openingImage}
            >
              <Camera size={17} /> Chụp ảnh
            </button>
            <button
              className="secondary"
              onClick={() => upload.current?.click()}
            >
              <ImagePlus size={17} /> Tải ảnh
            </button>
          </div>
          {image ? (
            <>
              <div
                className="ocr-preview"
                style={{
                  width: `min(100%, ${24 * ratio}rem)`,
                  aspectRatio: ratio,
                }}
              >
                <img
                  src={image.url}
                  alt="Ảnh cần nhận dạng"
                  style={{
                    width: rotated ? `${100 * originalRatio}%` : "100%",
                    transform: `translate(-50%, -50%) rotate(${turns * 90}deg)`,
                  }}
                />
                {crop > 0 && (
                  <span
                    className="ocr-crop"
                    style={{ inset: `${crop}%` }}
                    aria-hidden="true"
                  />
                )}
              </div>
              <div className="language-actions">
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => setTurns((value) => (value + 1) % 4)}
                >
                  <RotateCw size={16} /> Xoay 90°
                </button>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => {
                    setImage(null);
                    setImageError("");
                  }}
                >
                  <X size={16} /> Bỏ ảnh
                </button>
              </div>
              <label className="ocr-crop-control">
                <span>Cắt lề ảnh · {crop}%</span>
                <input
                  type="range"
                  min={0}
                  max={35}
                  value={crop}
                  disabled={busy}
                  onChange={(event) => setCrop(Number(event.target.value))}
                />
              </label>
              <div className="language-actions">
                <button className="primary" disabled={busy} onClick={recognize}>
                  <ScanText size={17} /> Nhận chữ
                </button>
                {task === "ocr" && (
                  <button className="secondary" onClick={stop}>
                    Dừng
                  </button>
                )}
              </div>
            </>
          ) : (
            <p className="ocr-empty muted">
              Chụp hoặc tải ảnh chứa văn bản tiếng Nhật
            </p>
          )}
          {openingImage && (
            <p role="status" className="notice">
              Đang mở ảnh…
            </p>
          )}
          {task === "ocr" && (
            <p role="status" className="notice">
              Đang đọc ảnh…
            </p>
          )}
          {imageError && (
            <p role="alert" className="notice error">
              {imageError}
            </p>
          )}
        </section>
        <form className="panel language-panel" onSubmit={analyze}>
          <h2>Văn bản tiếng Nhật</h2>
          <textarea
            id="analysis-text"
            aria-label="Văn bản tiếng Nhật"
            lang="ja"
            value={text}
            rows={9}
            maxLength={ANALYSIS_LIMIT}
            placeholder="Nhập, dán hoặc nhận chữ từ ảnh…"
            readOnly={busy}
            onChange={(event) => {
              setText(event.target.value);
              setTextError("");
              setResult(null);
            }}
          />
          {!!recognized?.latinRuns && (
            <p className="small muted" role="status">
              Đã bỏ qua {recognized.latinRuns} vùng chữ Latin.
            </p>
          )}
          {recognized?.review && (
            <p className="small muted">
              Có chữ chưa rõ. Hãy đối chiếu với ảnh trước khi phân tích.
            </p>
          )}
          {recognized?.limited && (
            <p className="small muted">
              Ảnh vượt giới hạn nhận dạng. Hãy cắt ảnh thành từng phần để đọc
              thêm.
            </p>
          )}
          <div className="language-actions">
            <button
              className="primary"
              type="submit"
              disabled={busy || !text.trim()}
            >
              Phân tích văn bản
            </button>
            {task === "analysis" && (
              <button className="secondary" type="button" onClick={stop}>
                Dừng
              </button>
            )}
          </div>
          {task === "analysis" && (
            <p role="status" className="notice">
              Đang phân tích…
            </p>
          )}
          {textError && (
            <p role="alert" className="notice error">
              {textError}
            </p>
          )}
        </form>
      </div>
      {result && <AnalysisResults result={result} />}
      {camera && (
        <CameraCapture
          onClose={() => setCamera(false)}
          onCapture={(file) => {
            setCamera(false);
            void select(file);
          }}
          onChooseFile={() => {
            setCamera(false);
            upload.current?.click();
          }}
        />
      )}
    </div>
  );
}
