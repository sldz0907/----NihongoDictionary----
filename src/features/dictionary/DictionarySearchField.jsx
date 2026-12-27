import { useEffect, useId, useState } from "react";
import { Search } from "lucide-react";
import { api } from "./dictionaryApi";

export default function DictionarySearchField({
  query,
  direction,
  onChange,
  onSearch,
  onSelect,
}) {
  const listId = useId();
  const [draft, setDraft] = useState(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [active, setActive] = useState(-1);
  const [snapshot, setSnapshot] = useState(null);
  const value = draft ?? query;
  const term = showSuggestions && draft === null ? query.trim() : "";
  const options =
    term && snapshot?.term === term && snapshot.direction === direction
      ? snapshot.items
      : [];
  const activeId = options[active] ? `${listId}-${active}` : undefined;

  useEffect(() => {
    if (!term) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { items } = await api.wordSuggestions(
          term,
          direction,
          controller.signal,
        );
        if (!controller.signal.aborted) setSnapshot({ term, direction, items });
      } catch {
        // Search results still report connection errors and can be retried.
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [term, direction]);

  useEffect(() => {
    if (activeId)
      document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  function close() {
    setShowSuggestions(false);
    setActive(-1);
  }

  function change(value) {
    setActive(-1);
    setShowSuggestions(true);
    onChange(value);
  }

  function select(item) {
    close();
    onSelect(item.entryId, {
      headword: item.headword,
      reading: item.reading,
      senseId: item.matchedSenseIds?.[0],
    });
  }

  function handleKey(e) {
    if (draft !== null || e.nativeEvent.isComposing || e.keyCode === 229)
      return;
    if (e.key === "Escape" && showSuggestions) {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!options.length) {
        setShowSuggestions(true);
        return;
      }
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((current) =>
        current < 0
          ? step === 1
            ? 0
            : options.length - 1
          : (current + step + options.length) % options.length,
      );
    } else if (e.key === "Enter" && options[active]) {
      e.preventDefault();
      select(options[active]);
    }
  }

  return (
    <div className="dictionary-search-box">
      <form
        className="search-field"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft !== null || !query.trim()) return;
          close();
          onSearch();
        }}
      >
        <Search size={23} aria-hidden="true" />
        <input
          type="text"
          role="combobox"
          aria-label="Từ cần tra"
          aria-autocomplete="list"
          aria-expanded={options.length > 0}
          aria-controls={options.length ? listId : undefined}
          aria-activedescendant={activeId}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={
            direction === "ja"
              ? "Nhập Kanji, Hiragana, Katakana hoặc romaji…"
              : "Nhập nghĩa tiếng Việt…"
          }
          value={value}
          onFocus={() => setShowSuggestions(true)}
          onBlur={close}
          onKeyDown={handleKey}
          onCompositionStart={(e) => {
            close();
            setDraft(e.currentTarget.value);
          }}
          onCompositionEnd={(e) => {
            setDraft(null);
            change(e.currentTarget.value);
          }}
          onChange={(e) => {
            if (draft !== null || e.nativeEvent.isComposing)
              setDraft(e.target.value);
            else change(e.target.value);
          }}
        />
        {value && (
          <button
            type="button"
            className="icon-btn dictionary-clear-query"
            aria-label="Xóa từ khóa"
            onClick={() => {
              close();
              onChange("");
            }}
          >
            Xóa
          </button>
        )}
        <button className="primary search-submit" disabled={!value.trim()}>
          Tra từ
        </button>
      </form>
      {options.length > 0 && (
        <div
          className="dictionary-suggestions"
          role="listbox"
          aria-label="Gợi ý từ vựng"
          id={listId}
        >
          {options.map((item, index) => (
            <div
              className="dictionary-suggestion"
              key={item.entryId}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => select(item)}
            >
              <span className="suggestion-term" lang="ja">
                <strong>{item.headword}</strong>
                {item.reading !== item.headword && <span>{item.reading}</span>}
                {item.hanViet && (
                  <span className="suggestion-han-viet" lang="vi">
                    {item.hanViet.toUpperCase()}
                  </span>
                )}
              </span>
              <span className="suggestion-meaning">
                {item.summaryVi || "Chưa có bản dịch tiếng Việt"}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
