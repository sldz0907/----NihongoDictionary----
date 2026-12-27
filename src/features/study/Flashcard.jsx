import { useState } from "react";
export default function Flashcard({ card, onFlip, flipped: controlled }) {
  const [local, setLocal] = useState(false);
  const flipped = controlled ?? local;
  function flip() {
    setLocal(!flipped);
    onFlip?.(!flipped);
  }
  return (
    <button
      className="study-card"
      onClick={flip}
      aria-label={
        flipped ? "Mặt sau, bấm để xem mặt trước" : "Mặt trước, bấm để lật thẻ"
      }
      aria-pressed={flipped}
    >
      <span className="muted small">{flipped ? "MẶT SAU" : "MẶT TRƯỚC"}</span>
      <span
        className={flipped ? "study-answer" : "study-word"}
        lang={flipped ? undefined : "ja"}
      >
        {flipped ? card.back : card.front}
      </span>
      {flipped && (
        <>
          <span lang="ja">{card.reading}</span>
          {card.example && <span lang="ja">{card.example}</span>}
          {card.translation && <span>{card.translation}</span>}
        </>
      )}
    </button>
  );
}
