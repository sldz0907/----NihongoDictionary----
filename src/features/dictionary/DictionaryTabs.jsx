const modes = [
  ["search", "Từ vựng"],
  ["kanjiLookup", "Hán tự"],
  ["grammar", "Ngữ pháp"],
  ["translate", "Dịch câu"],
];

export default function DictionaryTabs({ active, go }) {
  return (
    <div
      className="search-tabs dictionary-modes"
      role="group"
      aria-label="Loại tra cứu"
    >
      {modes.map(([page, label]) => (
        <button
          key={page}
          className={active === page ? "selected" : ""}
          aria-pressed={active === page}
          onClick={() => active !== page && go(page)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
