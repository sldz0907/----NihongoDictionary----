import { useEffect, useRef, useState } from "react";
import { recognizeKanjiImage } from "./kanjiImageRecognition";
import { api } from "../dictionary/dictionaryApi";
import "./KanjiPad.css";

const SIDE = 400;
export default function KanjiPad({ onChoose, onOpenWord }) {
  const canvas = useRef(null),
    paths = useRef([]),
    redo = useRef([]),
    pointer = useRef(null);
  const frame = useRef(null),
    timer = useRef(null),
    request = useRef(null),
    version = useRef(0),
    mounted = useRef(true);
  const [count, setCount] = useState(0),
    [canRedo, setCanRedo] = useState(false),
    [drawing, setDrawing] = useState(false);
  const [candidates, setCandidates] = useState([]),
    [selection, setSelection] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [searched, setSearched] = useState(false);
  const [words, setWords] = useState([]),
    [wordBusy, setWordBusy] = useState(false),
    [wordError, setWordError] = useState("");
  function paint() {
    const element = canvas.current;
    if (!element) return;
    const ctx = element.getContext("2d");
    ctx.setTransform(element.width / SIDE, 0, 0, element.height / SIDE, 0, 0);
    ctx.clearRect(0, 0, SIDE, SIDE);
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = "#153f36";
    ctx.fillStyle = "#153f36";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const points of paths.current) {
      if (!points.length) continue;
      ctx.beginPath();
      ctx.moveTo(...points[0]);
      for (const point of points.slice(1)) ctx.lineTo(...point);
      if (points.length === 1) {
        ctx.arc(points[0][0], points[0][1], 2.25, 0, Math.PI * 2);
        ctx.fill();
      } else ctx.stroke();
    }
  }
  function queuePaint() {
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      paint();
    });
  }
  function invalidate() {
    version.current++;
    clearTimeout(timer.current);
    request.current?.abort();
    setCandidates([]);
    setSelection("");
    setWords([]);
    setError("");
    setSearched(false);
    setBusy(false);
  }
  async function find() {
    if (!paths.current.length || pointer.current !== null) return;
    clearTimeout(timer.current);
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const current = version.current;
    paint();
    setBusy(true);
    setError("");
    try {
      const element = canvas.current;
      const image = element
        .getContext("2d")
        .getImageData(0, 0, element.width, element.height);
      const found = await recognizeKanjiImage(image, controller.signal);
      if (
        !mounted.current ||
        controller.signal.aborted ||
        current !== version.current
      )
        return;
      setCandidates(found);
      setSelection(found[0]?.character ?? "");
      setSearched(true);
    } catch (e) {
      if (
        mounted.current &&
        !controller.signal.aborted &&
        current === version.current
      )
        setError(e.message);
    } finally {
      if (
        mounted.current &&
        !controller.signal.aborted &&
        current === version.current
      )
        setBusy(false);
    }
  }
  function schedule() {
    clearTimeout(timer.current);
    if (paths.current.length) timer.current = setTimeout(find, 400);
  }
  function point(event) {
    const r = canvas.current.getBoundingClientRect();
    return [
      Math.max(0, Math.min(SIDE, ((event.clientX - r.left) * SIDE) / r.width)),
      Math.max(0, Math.min(SIDE, ((event.clientY - r.top) * SIDE) / r.height)),
    ];
  }
  function begin(e) {
    if (pointer.current !== null || e.isPrimary === false || e.button > 0)
      return;
    invalidate();
    pointer.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    redo.current = [];
    setCanRedo(false);
    paths.current.push([point(e)]);
    setCount(paths.current.length);
    setDrawing(true);
    queuePaint();
  }
  function move(e) {
    if (pointer.current !== e.pointerId) return;
    const line = paths.current.at(-1);
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const event of events.length ? events : [e]) {
      const p = point(event),
        last = line.at(-1);
      if (
        Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.35 &&
        line.length < 4096
      )
        line.push(p);
    }
    queuePaint();
  }
  function end(e, append = true) {
    if (pointer.current !== e.pointerId) return;
    if (append) move(e);
    pointer.current = null;
    setDrawing(false);
    paint();
    schedule();
  }
  function undo() {
    if (pointer.current !== null) return;
    invalidate();
    const last = paths.current.pop();
    if (last) redo.current.push(last);
    setCount(paths.current.length);
    setCanRedo(redo.current.length > 0);
    paint();
    schedule();
  }
  function restore() {
    invalidate();
    const line = redo.current.pop();
    if (line) paths.current.push(line);
    setCount(paths.current.length);
    setCanRedo(redo.current.length > 0);
    paint();
    schedule();
  }
  function clear() {
    invalidate();
    paths.current = [];
    redo.current = [];
    setCount(0);
    setCanRedo(false);
    paint();
  }
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
      request.current?.abort();
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setWords([]);
    setWordError("");
    if (!selection) {
      setWordBusy(false);
      return () => controller.abort();
    }
    setWordBusy(true);
    api
      .suggestedWords(selection, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          const unique = [
            ...new Map(result.items.map((w) => [w.headword, w])).values(),
          ];
          unique.sort((a, b) =>
            a.headword === selection
              ? -1
              : b.headword === selection
                ? 1
                : [...a.headword].length - [...b.headword].length,
          );
          setWords(unique.slice(0, 6));
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setWordError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setWordBusy(false);
      });
    return () => controller.abort();
  }, [selection]);
  return (
    <div className="image-kanji-pad">
      <p className="kanji-help">
        Viết một chữ. Chữ và từ gần giống sẽ tự xuất hiện khi bạn dừng bút.
      </p>
      <div className="kanji-drawing">
        <canvas
          ref={canvas}
          width={800}
          height={800}
          className="kanji-pad"
          aria-label="Bảng vẽ Kanji"
          onPointerDown={begin}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={(e) => end(e, false)}
          onLostPointerCapture={(e) => {
            if (pointer.current === e.pointerId) {
              pointer.current = null;
              setDrawing(false);
              schedule();
            }
          }}
        />
        <div className="kanji-tools">
          <span>{count} nét</span>
          <button
            className="secondary"
            onClick={undo}
            disabled={!count || drawing}
          >
            Xóa nét cuối
          </button>
          <button
            className="secondary"
            onClick={restore}
            disabled={!canRedo || drawing}
          >
            Làm lại nét
          </button>
          <button
            className="secondary"
            onClick={clear}
            disabled={!count || drawing}
          >
            Xóa bảng
          </button>
        </div>
        <div className="kanji-live-status" role="status" aria-live="polite">
          {drawing
            ? "Đang viết…"
            : busy
              ? "Đang tìm chữ gần giống…"
              : !count
                ? "Bạn có thể viết bằng chuột, ngón tay hoặc bút cảm ứng."
                : searched && !candidates.length
                  ? "Chưa tìm được chữ phù hợp. Hãy thử viết rõ hơn hoặc nhập bằng bàn phím."
                  : candidates.length
                    ? "Chọn chữ phù hợp để xem từ gợi ý."
                    : "Đang chờ bạn dừng bút…"}
        </div>
        {error && (
          <div className="notice error" role="alert">
            {error}
            <button className="secondary" onClick={find} disabled={drawing}>
              Thử lại nhận dạng
            </button>
          </div>
        )}
      </div>
      <div className="kanji-results">
        <h3 className="kanji-results-title">Chữ và từ gợi ý</h3>
        <div
          className="candidate-list"
          role="group"
          aria-label="Chữ Kanji gợi ý"
        >
          {candidates.map((c) => (
            <button
              className="secondary"
              lang="ja"
              key={c.character}
              aria-pressed={selection === c.character}
              onClick={() => setSelection(c.character)}
            >
              {c.character}
            </button>
          ))}
        </div>
        {selection && (
          <section className="kanji-word-suggestions" aria-label="Từ gợi ý">
            <div className="kanji-suggestion-heading">
              <h3>
                Từ có chữ <span lang="ja">{selection}</span>
              </h3>
              <button
                className="text-button"
                onClick={() => onChoose(selection)}
              >
                Tra chữ {selection}
              </button>
            </div>
            {wordBusy ? (
              <p role="status">Đang tìm từ trong từ điển…</p>
            ) : wordError ? (
              <p className="notice error" role="alert">
                {wordError}
                <button
                  className="text-button"
                  onClick={() => onChoose(selection)}
                >
                  Mở trang tra từ
                </button>
              </p>
            ) : !words.length ? (
              <p>Chưa có từ chứa chữ này trong bộ từ điển.</p>
            ) : (
              <ul>
                {words.map((w) => (
                  <li key={w.entryId}>
                    <button
                      className="kanji-word-item"
                      onClick={() =>
                        onOpenWord
                          ? onOpenWord(w.entryId)
                          : onChoose(w.headword)
                      }
                    >
                      <span>
                        <b lang="ja">{w.headword}</b>
                        <span lang="ja">{w.reading}</span>
                      </span>
                      <small>
                        {w.summaryVi || "Chưa có bản dịch tiếng Việt"}
                      </small>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
      <p className="small muted kanji-attribution">
        Nhận dạng hình chữ đã vẽ bằng{" "}
        <a
          href="https://github.com/dariyooo/DaKanji-Single-Kanji-Recognition/releases/tag/v2.0"
          target="_blank"
          rel="noreferrer"
        >
          DaKanji
        </a>
        . Mẫu dự phòng từ{" "}
        <a href="https://kanjivg.tagaini.net/" target="_blank" rel="noreferrer">
          KanjiVG
        </a>{" "}
        · CC BY-SA 3.0. Nếu chữ chưa đúng, chọn ứng viên khác hoặc viết lại.
      </p>
    </div>
  );
}
