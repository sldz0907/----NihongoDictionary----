import { useEffect, useRef, useState } from "react";
import { learning } from "./learningApi";
import Flashcard from "./Flashcard";
const ratings = [
  { value: 0, label: "Lặp lại" },
  { value: 3, label: "Khó" },
  { value: 4, label: "Tốt" },
  { value: 5, label: "Dễ" },
];
export default function ReviewPage({ deckId, go }) {
  const [queue, setQueue] = useState([]),
    [stats, setStats] = useState(null),
    [flipped, setFlipped] = useState(false),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [total, setTotal] = useState(0),
    [passed, setPassed] = useState(0);
  const attempt = useRef(null),
    lock = useRef(false);
  const card = queue[0];
  async function load(lastCardId) {
    setLoading(true);
    setError("");
    try {
      const [q, s] = await Promise.all([
        learning.due(deckId, lastCardId),
        learning.stats(deckId),
      ]);
      setQueue(q);
      setStats(s);
      setFlipped(false);
      attempt.current = null;
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, [deckId]);
  async function grade(value) {
    if (lock.current || !flipped || !card) return;
    lock.current = true;
    setBusy(true);
    setError("");
    // Keep the same payload after an uncertain network response; retries cannot schedule twice.
    if (!attempt.current)
      attempt.current = {
        grade: value,
        version: card.version,
        requestId: crypto.randomUUID(),
        revealed: true,
      };
    try {
      const result = await learning.review(card.id, attempt.current);
      attempt.current = null;
      setTotal((v) => v + 1);
      if (result.grade >= 4) setPassed((v) => v + 1);
      setFlipped(false);
      setQueue([]);
      await load(card.id);
    } catch (e) {
      setError(e.message);
      if (e.status === 409) attempt.current = null;
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  useEffect(() => {
    const key = (e) => {
      if (
        e.repeat ||
        busy ||
        !card ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(
          document.activeElement?.tagName,
        )
      )
        return;
      if (e.code === "Space") {
        if (document.activeElement?.tagName === "BUTTON") return;
        e.preventDefault();
        setFlipped((v) => !v);
      } else if (flipped && /^[1-4]$/.test(e.key) && !attempt.current) {
        e.preventDefault();
        grade(ratings[Number(e.key) - 1].value);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [busy, card, flipped]);
  return (
    <section className="study-page">
      <div className="study-heading">
        <div>
          <h1>Ôn tập flashcard</h1>
        </div>
        <button className="secondary" onClick={() => go("decks")}>
          Bộ thẻ của tôi
        </button>
      </div>
      {stats && (
        <div className="study-metrics">
          <span>
            <b>{stats.due}</b> thẻ cần ôn
          </span>
          <span>
            <b>{stats.reviewedToday}</b> lượt ôn hôm nay
          </span>
          <span>
            <b>{total}</b> lượt trong phiên · {passed} nhớ được
          </span>
        </div>
      )}
      {error && (
        <div role="alert" className="notice error">
          {error}
          <div className="study-actions">
            {attempt.current && (
              <button
                className="secondary"
                disabled={busy}
                onClick={() => grade(attempt.current.grade)}
              >
                Gửi lại cùng đánh giá
              </button>
            )}
            <button
              className="secondary"
              disabled={busy}
              onClick={() => load()}
            >
              Tải lại hàng đợi
            </button>
          </div>
        </div>
      )}
      {loading ? (
        <p role="status">Đang tải lịch ôn…</p>
      ) : card ? (
        <div className="panel review-panel">
          <p className="small muted">
            {queue.length} thẻ trong lượt tải · phím Space để lật, 1–4 để đánh
            giá
          </p>
          <Flashcard
            key={`${card.id}:${card.version}`}
            card={card}
            flipped={flipped}
            onFlip={(v) => !busy && setFlipped(v)}
          />
          <div className="grade-grid">
            {ratings.map(({ value, label }, i) => (
              <button
                key={value}
                className={i < 2 ? "secondary" : "primary"}
                disabled={!flipped || busy || !!attempt.current}
                onClick={() => grade(value)}
              >
                {label}
              </button>
            ))}
          </div>
          {!flipped && (
            <p className="muted small">
              Hãy nghĩ câu trả lời trước khi lật mặt sau.
            </p>
          )}
        </div>
      ) : !error ? (
        <div className="panel">
          <h2>{total ? "Đã hoàn thành lượt ôn" : "Chưa có thẻ cần ôn"}</h2>
          <p>
            {stats?.nextDueAt
              ? `Ngày ôn tiếp theo: ${new Date(stats.nextDueAt).toLocaleDateString("vi-VN", { timeZone: stats.timeZone })}`
              : "Thêm thẻ mới từ từ điển để bắt đầu."}
          </p>
          <div className="study-actions">
            <button className="primary" onClick={() => go("search")}>
              Tra từ mới
            </button>
            <button className="secondary" onClick={() => load()}>
              Kiểm tra lại
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
