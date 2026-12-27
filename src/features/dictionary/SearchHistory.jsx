import { Clock } from "lucide-react";

export default function SearchHistory({ entries, onOpen, onClear, onRemove }) {
  return (
    <aside
      className="dictionary-history"
      id="dictionary-history"
      aria-labelledby="dictionary-history-title"
    >
      <div className="dictionary-section-head">
        <h2 id="dictionary-history-title">
          <Clock size={17} /> Lịch sử tra từ
        </h2>
        {entries.length > 0 && (
          <button className="history-clear" onClick={onClear}>
            Xóa lịch sử
          </button>
        )}
      </div>
      {entries.length ? (
        <ul className="history-list">
          {entries.map((entry) => (
            <li key={entry.key}>
              <button className="history-item" onClick={() => onOpen(entry)}>
                <span className="history-text">
                  <b lang={entry.kind === "word" ? "ja" : undefined}>
                    {entry.label}
                  </b>
                  <small>
                    {entry.kind === "word"
                      ? entry.detail
                      : entry.direction === "ja"
                        ? "Nhật sang Việt"
                        : "Việt sang Nhật"}
                  </small>
                </span>
              </button>
              <button
                className="history-remove"
                aria-label={`Xóa ${entry.label} khỏi lịch sử`}
                onClick={() => onRemove(entry.key)}
              >
                Xóa
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="history-empty">
          Từ khóa đã tra và mục từ đã mở sẽ xuất hiện ở đây.
        </p>
      )}
    </aside>
  );
}
