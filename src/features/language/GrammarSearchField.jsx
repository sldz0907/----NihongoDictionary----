import { useEffect, useId, useState } from "react";
import { Search } from "lucide-react";
import { fetchGrammarSuggestions } from "./languageApi";
import { findGrammar } from "./languageText";

export default function GrammarSearchField({
  query,
  level,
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
    term && snapshot?.term === term && snapshot.level === level
      ? snapshot.items
      : [];
  const activeId = options[active] ? `${listId}-${active}` : undefined;

  useEffect(() => {
    if (!term) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { items } = await fetchGrammarSuggestions(
          term,
          level,
          controller.signal,
        );
        if (!controller.signal.aborted) setSnapshot({ term, level, items });
      } catch (err) {
        if (err.name === "AbortError" || controller.signal.aborted) return;
        setSnapshot({
          term,
          level,
          items: findGrammar(term, level).slice(0, 6),
        });
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [term, level]);

  useEffect(() => {
    if (activeId)
      document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  function close() {
    setShowSuggestions(false);
    setActive(-1);
  }

  function change(next) {
    setActive(-1);
    setShowSuggestions(true);
    onChange(next);
  }

  function select(item) {
    close();
    onSelect(item);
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
          if (draft !== null) return;
          close();
          onSearch();
        }}
      >
        <Search size={23} aria-hidden="true" />
        <input
          type="text"
          role="combobox"
          aria-label="Ngữ pháp cần tra"
          aria-autocomplete="list"
          aria-expanded={options.length > 0}
          aria-controls={options.length ? listId : undefined}
          aria-activedescendant={activeId}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="Nhập mẫu ngữ pháp, romaji hoặc nghĩa tiếng Việt…"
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
        <button
          className="primary search-submit"
          disabled={!value.trim() && !level}
        >
          Tra ngữ pháp
        </button>
      </form>
      {options.length > 0 && (
        <div
          className="dictionary-suggestions"
          role="listbox"
          aria-label="Gợi ý ngữ pháp"
          id={listId}
        >
          {options.map((item, index) => (
            <div
              className="dictionary-suggestion"
              key={item.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => select(item)}
            >
              <span className="suggestion-term">
                <span className="grammar-level">{item.level}</span>
                <strong lang="ja">{item.title}</strong>
              </span>
              <span className="suggestion-meaning">{item.meaning}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
