import { useEffect, useRef, useState } from "react";
import {
  Download,
  Layers,
  Pencil,
  Plus,
  Repeat,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { learning } from "./learningApi";
import Modal from "../../shared/Modal";
import Flashcard from "./Flashcard";
import CardEditor, { emptyCard } from "./CardEditor";
import "./DecksPage.css";

const cardsPerPage = 50;
const numberFormat = new Intl.NumberFormat("vi-VN");

export default function DecksPage({ id, go }) {
  const [decks, setDecks] = useState([]),
    [cards, setCards] = useState([]),
    [page, setPage] = useState(1),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [modal, setModal] = useState(null),
    [draft, setDraft] = useState(emptyCard),
    [target, setTarget] = useState(id || ""),
    [deckDraft, setDeckDraft] = useState({ name: "", description: "" });
  const deck = decks.find((d) => d.id === id);
  const counts = id
    ? { cards: deck?.cards ?? 0, due: deck?.due ?? 0 }
    : decks.reduce(
        (total, item) => ({
          cards: total.cards + item.cards,
          due: total.due + item.due,
        }),
        { cards: 0, due: 0 },
      );
  const pageCount = Math.max(1, Math.ceil(counts.cards / cardsPerPage));
  const lock = useRef(false),
    generation = useRef(0);
  async function load() {
    const revision = ++generation.current;
    setLoading(true);
    try {
      const [d, c] = await Promise.all([
        learning.decks(),
        id ? learning.cards(id, page) : Promise.resolve([]),
      ]);
      if (revision !== generation.current) return;
      const cardCount = d.find((item) => item.id === id)?.cards ?? 0;
      const lastPage = Math.max(1, Math.ceil(cardCount / cardsPerPage));
      if (id && page > lastPage) setPage(lastPage);
      setDecks(d);
      setCards(c);
      setError("");
    } catch (e) {
      if (revision === generation.current) setError(e.message);
    } finally {
      if (revision === generation.current) setLoading(false);
    }
  }
  useEffect(() => {
    setPage(1);
  }, [id]);
  useEffect(() => {
    load();
  }, [id, page]);
  async function run(action) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function edit(card) {
    setDraft(card || { ...emptyCard });
    setTarget(id);
    setModal({ kind: "card", id: card?.id });
  }
  async function save(e) {
    e.preventDefault();
    await run(async () => {
      if (modal.kind === "deck") {
        const result = await learning.saveDeck(deckDraft, modal.id);
        setModal(null);
        if (!modal.id) go("decks", result.id);
      } else {
        await learning.saveCard(target, draft, modal.id);
        setModal(null);
        setNotice("Đã lưu thẻ.");
      }
    });
  }
  async function exportCsv() {
    await run(async () => {
      const { csv } = await learning.export(id);
      const url = URL.createObjectURL(
        new Blob([csv], { type: "text/csv;charset=utf-8" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "kotoba-cards.csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
  async function importCsv(e) {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 10000000) {
      setError("CSV tối đa 10 MB.");
      return;
    }
    await run(async () => {
      const result = await learning.import(id, await file.text());
      setNotice(
        `Đã nhập ${result.imported} thẻ; bỏ qua ${result.skipped} thẻ trùng.`,
      );
    });
  }
  return (
    <section className="study-page decks-page">
      {id && (
        <button className="decks-back" onClick={() => go("decks")}>
          <Layers size={16} aria-hidden="true" /> Tất cả bộ thẻ
        </button>
      )}
      <header className="decks-header">
        <div className="decks-intro">
          <div>
            <h1>{id ? deck?.name || "Bộ thẻ" : "Bộ thẻ của tôi"}</h1>
            {id && deck?.description && <p>{deck.description}</p>}
          </div>
          <div className="decks-actions">
            {id ? (
              deck && (
                <>
                  <button
                    className={deck.due ? "decks-primary" : "decks-secondary"}
                    onClick={() => go("review", id)}
                  >
                    <Repeat size={17} aria-hidden="true" /> Ôn bộ này
                  </button>
                  <button
                    className={deck.due ? "decks-secondary" : "decks-primary"}
                    onClick={() => edit()}
                  >
                    <Plus size={18} aria-hidden="true" /> Thêm thẻ
                  </button>
                </>
              )
            ) : (
              <button
                className="decks-primary"
                onClick={() => {
                  setDeckDraft({ name: "", description: "" });
                  setModal({ kind: "deck" });
                }}
              >
                <Plus size={18} aria-hidden="true" /> Tạo bộ thẻ
              </button>
            )}
          </div>
        </div>
        {((!loading && !error) || decks.length > 0) && (!id || deck) && (
          <dl className="decks-summary">
            {!id && (
              <div>
                <dt>Bộ thẻ</dt>
                <dd>{numberFormat.format(decks.length)}</dd>
              </div>
            )}
            <div>
              <dt>{id ? "Thẻ trong bộ" : "Tổng số thẻ"}</dt>
              <dd>{numberFormat.format(counts.cards)}</dd>
            </div>
            <div data-due={counts.due > 0}>
              <dt>Cần ôn</dt>
              <dd>{numberFormat.format(counts.due)}</dd>
            </div>
          </dl>
        )}
      </header>
      {error && (
        <p className="notice error" role="alert">
          {error} <button onClick={load}>Tải lại</button>
        </p>
      )}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {loading ? (
        <p className="decks-status" role="status">
          Đang tải bộ thẻ…
        </p>
      ) : !id ? (
        decks.length > 0 ? (
          <ul className="decks-grid" aria-label="Danh sách bộ thẻ">
            {decks.map((item) => (
              <li className="decks-tile" key={item.id}>
                <div className="decks-tile-content">
                  <span className="decks-emblem">
                    <Layers size={21} aria-hidden="true" />
                  </span>
                  <h2>{item.name}</h2>
                  {item.description && <p>{item.description}</p>}
                </div>
                <div className="decks-tile-meta">
                  <span>
                    <b>{numberFormat.format(item.cards)}</b> thẻ
                  </span>
                  <span className="decks-due" data-due={item.due > 0}>
                    {numberFormat.format(item.due)} cần ôn
                  </span>
                </div>
                <div className="decks-tile-actions">
                  <button
                    className="decks-open"
                    onClick={() => go("decks", item.id)}
                  >
                    Mở bộ thẻ
                  </button>
                  <button
                    className="decks-tool"
                    aria-label={`Sửa bộ thẻ ${item.name}`}
                    title="Sửa bộ thẻ"
                    onClick={() => {
                      setDeckDraft(item);
                      setModal({ kind: "deck", id: item.id });
                    }}
                  >
                    <Pencil size={17} aria-hidden="true" />
                  </button>
                  <button
                    className="decks-tool decks-remove"
                    aria-label={`Xóa bộ thẻ ${item.name}`}
                    title="Xóa bộ thẻ"
                    onClick={() => setModal({ kind: "deleteDeck", deck: item })}
                  >
                    <Trash2 size={17} aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          !error && (
            <div className="decks-empty">
              <span className="decks-emblem">
                <Layers size={24} aria-hidden="true" />
              </span>
              <h2>Chưa có bộ thẻ nào</h2>
              <p>Tạo bộ đầu tiên hoặc lưu từ vựng, ngữ pháp khi tra từ điển.</p>
              <button className="decks-open" onClick={() => go("search")}>
                <Search size={17} aria-hidden="true" /> Tra từ điển
              </button>
            </div>
          )
        )
      ) : (
        deck && (
          <>
            <section className="decks-csv" aria-labelledby="decks-csv-title">
              <div>
                <h2 id="decks-csv-title">Tệp CSV</h2>
              </div>
              <div className="decks-actions">
                <button
                  className="decks-outline"
                  disabled={busy}
                  onClick={exportCsv}
                >
                  <Download size={17} aria-hidden="true" /> Xuất CSV
                </button>
                <label className="decks-outline file-button" data-busy={busy}>
                  <Upload size={17} aria-hidden="true" /> Nhập CSV
                  <input
                    type="file"
                    aria-label="Nhập CSV"
                    accept=".csv,text/csv"
                    disabled={busy}
                    onChange={importCsv}
                  />
                </label>
              </div>
            </section>
            {cards.length > 0 ? (
              <section
                className="decks-cards"
                aria-labelledby="decks-cards-title"
              >
                <h2 id="decks-cards-title">Thẻ trong bộ</h2>
                <ul className="decks-grid decks-word-grid">
                  {cards.map((card) => {
                    const due = new Date(card.dueAt);
                    return (
                      <li className="decks-word-card" key={card.id}>
                        <Flashcard card={card} />
                        <p className="decks-card-date">
                          Ngày ôn{" "}
                          <time dateTime={due.toISOString()}>
                            {due.toLocaleDateString("vi-VN")}
                          </time>
                        </p>
                        <div className="decks-tile-actions">
                          <button
                            className="decks-open"
                            onClick={() => edit(card)}
                          >
                            Sửa / chuyển bộ
                          </button>
                          {card.entryId && (
                            <button
                              className="decks-tool"
                              onClick={() => go("detail", card.entryId)}
                            >
                              Từ gốc
                            </button>
                          )}
                          {card.grammarSlug && (
                            <button
                              className="decks-tool"
                              onClick={() =>
                                go("grammarDetail", card.grammarSlug)
                              }
                            >
                              Ngữ pháp gốc
                            </button>
                          )}
                          <button
                            className="decks-tool decks-remove"
                            aria-label={`Xóa thẻ ${card.front}`}
                            title="Xóa thẻ"
                            onClick={() =>
                              setModal({ kind: "deleteCard", card })
                            }
                          >
                            <Trash2 size={17} aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : (
              !error && (
                <div className="decks-empty">
                  <span className="decks-emblem">
                    <Layers size={24} aria-hidden="true" />
                  </span>
                  <h2>Chưa có thẻ trong bộ</h2>
                  <p>
                    Lưu từ vựng hoặc ngữ pháp khi tra từ điển, hoặc dùng nút
                    Thêm thẻ để tự tạo.
                  </p>
                  <button className="decks-open" onClick={() => go("search")}>
                    <Search size={17} aria-hidden="true" /> Tra từ điển
                  </button>
                </div>
              )
            )}
            {pageCount > 1 && (
              <nav className="decks-pagination" aria-label="Phân trang bộ thẻ">
                <button
                  disabled={page === 1}
                  className="decks-outline"
                  onClick={() => setPage((p) => p - 1)}
                >
                  Trang trước
                </button>
                <span>
                  Trang {page} / {pageCount}
                </span>
                <button
                  disabled={page >= pageCount}
                  className="decks-outline"
                  onClick={() => setPage((p) => p + 1)}
                >
                  Trang sau
                </button>
              </nav>
            )}
          </>
        )
      )}
      {modal && (
        <Modal
          className="decks-dialog"
          title={
            modal.kind === "card"
              ? "Nội dung thẻ"
              : modal.kind === "deck"
                ? "Thông tin bộ thẻ"
                : "Xác nhận xóa"
          }
          onClose={() => !busy && setModal(null)}
        >
          {modal.kind.startsWith("delete") ? (
            <>
              <p>
                {modal.kind === "deleteDeck"
                  ? `Xóa bộ “${modal.deck.name}” và toàn bộ thẻ?`
                  : "Xóa thẻ này?"}
              </p>
              <div className="decks-dialog-actions">
                <button
                  className="decks-outline"
                  disabled={busy}
                  onClick={() => setModal(null)}
                >
                  Hủy
                </button>
                <button
                  disabled={busy}
                  className="decks-confirm-delete"
                  onClick={() =>
                    run(async () => {
                      if (modal.kind === "deleteDeck")
                        await learning.deleteDeck(modal.deck.id);
                      else await learning.deleteCard(modal.card.id);
                      setModal(null);
                    })
                  }
                >
                  Xóa vĩnh viễn
                </button>
              </div>
            </>
          ) : (
            <form className="decks-dialog-form" onSubmit={save}>
              {modal.kind === "deck" ? (
                <div className="study-form">
                  <label>
                    Tên bộ thẻ
                    <input
                      required
                      maxLength={100}
                      value={deckDraft.name}
                      onChange={(e) =>
                        setDeckDraft({ ...deckDraft, name: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    Mô tả
                    <textarea
                      maxLength={1000}
                      value={deckDraft.description}
                      onChange={(e) =>
                        setDeckDraft({
                          ...deckDraft,
                          description: e.target.value,
                        })
                      }
                    />
                  </label>
                </div>
              ) : (
                <>
                  <label>
                    Bộ thẻ
                    <select
                      value={target}
                      onChange={(e) => setTarget(e.target.value)}
                    >
                      {decks.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <CardEditor value={draft} onChange={setDraft} />
                </>
              )}
              <div className="decks-dialog-actions">
                <button
                  type="button"
                  className="decks-outline"
                  disabled={busy}
                  onClick={() => setModal(null)}
                >
                  Hủy
                </button>
                <button className="decks-save" disabled={busy}>
                  {busy ? "Đang lưu…" : "Lưu"}
                </button>
              </div>
            </form>
          )}
          {error && (
            <p className="notice error" role="alert">
              {error}
            </p>
          )}
        </Modal>
      )}
    </section>
  );
}
