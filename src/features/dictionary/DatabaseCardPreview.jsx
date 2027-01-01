import { useEffect, useRef, useState } from "react";
import { api } from "./dictionaryApi";
import { learning } from "../study/learningApi";
import CardEditor from "../study/CardEditor";
import Flashcard from "../study/Flashcard";
import GoogleSignIn from "../auth/GoogleSignIn";
export default function DatabaseCardPreview({ modal, user, onLogin, onClose }) {
  const [draft, setDraft] = useState(null),
    [decks, setDecks] = useState([]),
    [deck, setDeck] = useState(""),
    [name, setName] = useState(""),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false),
    [busy, setBusy] = useState(false),
    [retry, setRetry] = useState(0);
  const lock = useRef(false);
  useEffect(() => {
    if (modal.type === "grammarPreview") {
      const g = modal.grammar;
      setError("");
      setDraft({
        front: g.title,
        reading: [g.level, g.structure].filter(Boolean).join(" · "),
        back: [g.meaning, g.note].filter(Boolean).join("\n"),
        example: g.examples?.[0]?.[0] || "",
        translation: g.examples?.[0]?.[1] || "",
        grammarSlug: g.id,
      });
      return;
    }
    const c = new AbortController();
    setError("");
    api
      .preview(modal.entryId, modal.senseId, modal.selection, c.signal)
      .then((p) => {
        if (!c.signal.aborted)
          setDraft({
            ...p,
            example: p.example?.japanese || "",
            translation: p.example?.vietnamese || "",
            exampleId: p.example?.id,
            ...modal.selection,
          });
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [modal, retry]);
  useEffect(() => {
    let alive = true;
    if (user)
      learning
        .decks()
        .then((d) => {
          if (alive) {
            setDecks(d);
            setDeck(d[0]?.id || "");
          }
        })
        .catch((e) => {
          if (alive) setError(e.message);
        });
    return () => {
      alive = false;
    };
  }, [user?.id, retry]);
  async function save(e) {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      let id = deck;
      if (!id) {
        const created = await learning.saveDeck({ name, description: "" });
        id = created.id;
        setDeck(id);
        setDecks(await learning.decks());
      }
      await learning.saveCard(id, draft);
      setSaved(true);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  return (
    <div className="db-card-preview">
      {error && (
        <p role="alert" className="notice error">
          {error}{" "}
          <button onClick={() => setRetry((v) => v + 1)}>Thử lại</button>
        </p>
      )}
      {!draft ? (
        <p role="status">Đang dựng thẻ từ nghĩa đã chọn…</p>
      ) : saved ? (
        <>
          <p role="status">
            Đã lưu thẻ vào bộ của bạn. Thẻ mới đã sẵn sàng để ôn.
          </p>
          <button className="primary" onClick={onClose}>
            Hoàn tất
          </button>
        </>
      ) : (
        <>
          <Flashcard card={draft} />
          {!user ? (
            <>
              <p>
                Đăng nhập để lưu thẻ. Nội dung đang chọn sẽ được giữ tại đây.
              </p>
              <GoogleSignIn onSuccess={onLogin} />
            </>
          ) : (
            <form className="study-form" onSubmit={save}>
              <label>
                Bộ thẻ
                <select value={deck} onChange={(e) => setDeck(e.target.value)}>
                  <option value="">Tạo bộ mới</option>
                  {decks.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
              {!deck && (
                <label>
                  Tên bộ mới
                  <input
                    required
                    maxLength={100}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
              )}
              <CardEditor value={draft} onChange={setDraft} />
              <p className="muted small">
                Bạn có thể chỉnh nội dung hai mặt trước khi lưu.
              </p>
              <button className="primary" disabled={busy}>
                {busy ? "Đang lưu…" : "Lưu vào bộ thẻ"}
              </button>
            </form>
          )}
        </>
      )}
    </div>
  );
}
