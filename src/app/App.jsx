import { useEffect, useRef, useState } from "react";
import {
  Search,
  User,
  Menu,
  X,
  ChevronRight,
  Layers,
  Repeat,
  ScanText,
} from "lucide-react";
import "../styles/global.css";
import { useAppRoute } from "./routes";
import { authApi } from "../features/auth/authApi";
import { useDictionarySearch } from "../features/dictionary/useDictionarySearch";
import SearchPage from "../features/dictionary/SearchPage";
import DatabaseEntryPage from "../features/dictionary/DatabaseEntryPage";
import KanjiPage from "../features/kanji/KanjiPage";
import Modal from "../shared/Modal";
import KanjiPad from "../features/kanji/KanjiPad";
import DatabaseCardPreview from "../features/dictionary/DatabaseCardPreview";
import GoogleSignIn from "../features/auth/GoogleSignIn";
import DecksPage from "../features/study/DecksPage";
import ReviewPage from "../features/study/ReviewPage";
import AnalysisPage from "../features/language/AnalysisPage";
import GrammarPage from "../features/language/GrammarPage";
import GrammarDetailPage from "../features/language/GrammarDetailPage";
import TranslationPage from "../features/language/TranslationPage";
import ProfilePage from "../features/account/ProfilePage";
import { learning } from "../features/study/learningApi";
import "../features/study/study.css";
import "../features/language/language.css";

const titles = {
  search: "Tra từ điển",
  grammar: "Tra ngữ pháp",
  grammarDetail: "Chi tiết ngữ pháp",
  translate: "Dịch câu",
  analysis: "Phân tích ảnh",
  detail: "Chi tiết từ",
  kanji: "Chi tiết Hán tự",
  profile: "Tài khoản",
  login: "Đăng nhập",
  decks: "Bộ thẻ của tôi",
  review: "Ôn tập",
};
export default function App() {
  const [route, navigate] = useAppRoute();
  const [query, setQuery] = useState(
    () => new URLSearchParams(location.search).get("q") || "",
  );
  const [direction, setDirection] = useState(() =>
    new URLSearchParams(location.search).get("direction") === "vi"
      ? "vi"
      : "ja",
  );
  const [grammarQuery, setGrammarQuery] = useState("");
  const [grammarLevel, setGrammarLevel] = useState("");
  const [retry, setRetry] = useState(0),
    [modal, setModal] = useState(null),
    [mobile, setMobile] = useState(false);
  const [user, setUser] = useState(null),
    [accountBusy, setAccountBusy] = useState(true),
    [accountError, setAccountError] = useState("");
  const main = useRef(null),
    nav = useRef(null);
  const search = useDictionarySearch(
    route.page === "search" ? query : "",
    direction,
    retry,
  );
  const [study, setStudy] = useState(null);
  useEffect(() => {
    if (!user) {
      setStudy(null);
      return;
    }
    let alive = true;
    const load = () =>
      learning
        .stats()
        .then((s) => {
          if (alive) setStudy(s);
        })
        .catch(() => {});
    load();
    window.addEventListener("focus", load);
    return () => {
      alive = false;
      window.removeEventListener("focus", load);
    };
  }, [user?.id, route.page, modal]);
  function go(page, id, target) {
    navigate(page, id, false, target);
    setMobile(false);
    setTimeout(() => main.current?.focus({ preventScroll: true }), 0);
  }
  useEffect(() => {
    const c = new AbortController();
    authApi
      .me(c.signal)
      .then((u) => {
        if (!c.signal.aborted) setUser(u);
      })
      .catch((e) => {
        if (!c.signal.aborted && e.status !== 401) setAccountError(e.message);
      })
      .finally(() => {
        if (!c.signal.aborted) setAccountBusy(false);
      });
    return () => c.abort();
  }, []);
  useEffect(() => {
    const p = new URLSearchParams(location.search);
    p.delete("source");
    p.delete("demo");
    query ? p.set("q", query) : p.delete("q");
    p.set("direction", direction);
    history.replaceState(history.state, "", location.pathname + "?" + p);
  }, [query, direction]);
  useEffect(() => {
    const sync = () => {
      const p = new URLSearchParams(location.search);
      setQuery(p.get("q") || "");
      setDirection(p.get("direction") === "vi" ? "vi" : "ja");
    };
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  useEffect(() => {
    document.title = `${titles[route.page] || "Không tìm thấy trang"} · Kotoba`;
    window.scrollTo(0, 0);
  }, [route.page, route.id]);
  useEffect(() => {
    if (!mobile) return;
    const previous = document.activeElement;
    nav.current?.querySelector("button")?.focus();
    const handler = (e) => {
      if (e.key === "Escape") setMobile(false);
      if (e.key !== "Tab") return;
      const buttons = [...nav.current.querySelectorAll("button")];
      if (e.shiftKey && document.activeElement === buttons[0]) {
        e.preventDefault();
        buttons.at(-1)?.focus();
      } else if (!e.shiftKey && document.activeElement === buttons.at(-1)) {
        e.preventDefault();
        buttons[0]?.focus();
      }
    };
    document.addEventListener("keydown", handler);
    return () => {
      document.removeEventListener("keydown", handler);
      previous?.focus();
    };
  }, [mobile]);
  async function logout() {
    setAccountBusy(true);
    setAccountError("");
    try {
      await authApi.signOut();
      setUser(null);
    } catch (e) {
      if (e.status === 401) setUser(null);
      else setAccountError(e.message);
    } finally {
      setAccountBusy(false);
    }
  }
  function login(u) {
    setUser(u);
    setAccountError("");
    go("profile");
  }
  function preview(entryId, senseId, selection = {}) {
    if (senseId) setModal({ type: "preview", entryId, senseId, selection });
  }
  function previewGrammar(grammar) {
    if (grammar) setModal({ type: "grammarPreview", grammar });
  }
  const dictionaryPage = ["search", "grammar", "translate"].includes(
    route.page,
  );
  const active =
    dictionaryPage || ["detail", "kanji", "grammarDetail"].includes(route.page)
      ? "search"
      : route.page;
  return (
    <div className="app">
      <a className="skip" href="#main">
        Đến nội dung
      </a>
      {mobile && <div className="nav-shade" onClick={() => setMobile(false)} />}
      <aside
        className={`sidebar ${mobile ? "open" : ""}`}
        aria-label="Điều hướng chính"
        ref={nav}
      >
        <div className="sidebar-top-row">
          <button
            className="brand"
            onClick={() => go("search")}
            aria-label="Kotoba — trang tra từ"
          >
            <span className="brand-top">
              <span className="brand-mark">
                言<span>•</span>
              </span>
              <span className="brand-name">kotoba</span>
            </span>
            <span className="brand-caption">TỪNG TỪ, MỖI NGÀY</span>
          </button>
          <button
            type="button"
            className="icon-btn sidebar-close"
            aria-label="Đóng menu"
            onClick={() => setMobile(false)}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div className="nav-label">TỪ ĐIỂN TIẾNG NHẬT</div>
        <nav>
          {[
            { id: "search", icon: Search, label: "Tra từ điển" },
            { id: "analysis", icon: ScanText, label: "Phân tích ảnh" },
            { id: "decks", icon: Layers, label: "Bộ thẻ của tôi" },
            { id: "review", icon: Repeat, label: "Ôn tập" },
            { id: "profile", icon: User, label: "Tài khoản" },
          ].map((item) => (
            <button
              key={item.id}
              className={`nav-item ${active === item.id ? "active" : ""}`}
              aria-current={active === item.id ? "page" : undefined}
              onClick={() => go(item.id)}
            >
              <item.icon size={20} />
              <span>
                {item.label}
                {item.id === "review" && study?.due > 0
                  ? ` (${study.due})`
                  : ""}
              </span>
            </button>
          ))}
        </nav>
      </aside>
      <div className="workspace" inert={mobile || undefined}>
        <header className="topbar">
          <div className="top-left">
            <button
              className="icon-btn mobile-menu"
              aria-label="Mở menu"
              aria-expanded={mobile}
              onClick={() => setMobile(true)}
            >
              <Menu />
            </button>
            <span className="breadcrumb">
              Kotoba <ChevronRight size={13} />
              <b>{titles[route.page] || "Không tìm thấy trang"}</b>
            </span>
          </div>
          <div className="top-right">
            {user ? (
              <button
                className="avatar"
                onClick={() => go("profile")}
                aria-label="Mở tài khoản"
              >
                {user.displayName.slice(0, 1)}
              </button>
            ) : (
              <button className="text-login" onClick={() => go("login")}>
                Đăng nhập
              </button>
            )}
          </div>
        </header>
        <main
          id="main"
          className={
            dictionaryPage || route.page === "analysis"
              ? "dictionary-main"
              : undefined
          }
          tabIndex={-1}
          ref={main}
        >
          {route.page === "search" && (
            <SearchPage
              query={query}
              setQuery={setQuery}
              direction={direction}
              setDirection={setDirection}
              search={search}
              onRetry={() => setRetry((n) => n + 1)}
              go={go}
              onPreview={preview}
              onDraw={() => setModal({ type: "kanji" })}
              userId={user?.id}
              historyReady={!accountBusy}
            />
          )}
          {route.page === "grammar" && (
            <GrammarPage
              go={go}
              query={grammarQuery}
              setQuery={setGrammarQuery}
              level={grammarLevel}
              setLevel={setGrammarLevel}
              onPreview={previewGrammar}
            />
          )}
          {route.page === "grammarDetail" && (
            <GrammarDetailPage
              slug={route.id}
              go={go}
              onPreview={previewGrammar}
            />
          )}
          {route.page === "translate" && (
            <TranslationPage
              go={go}
              initialDirection={direction}
              initialText={query}
            />
          )}
          {route.page === "analysis" && <AnalysisPage go={go} />}
          {route.page === "detail" && (
            <DatabaseEntryPage
              id={route.id}
              target={route.target}
              go={go}
              onPreview={preview}
              userId={user?.id}
              historyReady={!accountBusy}
            />
          )}
          {route.page === "kanji" && <KanjiPage character={route.id} go={go} />}
          {["decks", "review"].includes(route.page) &&
            (accountBusy ? (
              <p role="status">Đang kiểm tra tài khoản…</p>
            ) : !user ? (
              <section className="panel auth-gate-panel">
                <h1>Đăng nhập để học với bộ thẻ</h1>
                <p>Bộ thẻ và lịch ôn được lưu riêng theo tài khoản.</p>
                <GoogleSignIn
                  onSuccess={(u) => {
                    setUser(u);
                    setAccountError("");
                  }}
                />
              </section>
            ) : route.page === "decks" ? (
              <DecksPage
                key={`${user.id}:${route.id || "all"}`}
                id={route.id}
                go={go}
              />
            ) : (
              <ReviewPage
                key={`${user.id}:${route.id ?? "all"}`}
                deckId={route.id}
                go={go}
              />
            ))}
          {["profile", "login"].includes(route.page) && (
            <ProfilePage
              user={user}
              study={study}
              accountBusy={accountBusy}
              accountError={accountError}
              onLogin={login}
              onLogout={logout}
              go={go}
            />
          )}
          {!titles[route.page] && (
            <section className="panel not-found-panel">
              <h1>Không tìm thấy trang</h1>
              <button className="secondary" onClick={() => go("search")}>
                Về tra từ
              </button>
            </section>
          )}
        </main>
        <nav className="mobile-bottom-nav" aria-label="Điều hướng nhanh">
          {[
            { id: "search", icon: Search, label: "Từ điển" },
            { id: "analysis", icon: ScanText, label: "Quét ảnh" },
            { id: "decks", icon: Layers, label: "Bộ thẻ" },
            { id: "review", icon: Repeat, label: "Ôn tập" },
            { id: "profile", icon: User, label: "Hồ sơ" },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              className={`mobile-nav-item ${active === item.id ? "active" : ""}`}
              aria-current={active === item.id ? "page" : undefined}
              onClick={() => go(item.id)}
            >
              <span className="mobile-nav-icon">
                <item.icon size={20} aria-hidden="true" />
                {item.id === "review" && study?.due > 0 && (
                  <span className="mobile-nav-badge">
                    {study.due > 99 ? "99+" : study.due}
                  </span>
                )}
              </span>
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
      </div>
      {modal && (
        <Modal
          className={modal.type === "kanji" ? "kanji-modal" : ""}
          title={modal.type === "kanji" ? "Vẽ Kanji để tra" : "Xem trước thẻ"}
          onClose={() => setModal(null)}
        >
          {modal.type === "kanji" ? (
            <KanjiPad
              onOpenWord={(id) => {
                setModal(null);
                go("detail", id);
              }}
              onChoose={(c) => {
                setQuery(c);
                setDirection("ja");
                setModal(null);
                go("search");
              }}
            />
          ) : (
            <DatabaseCardPreview
              modal={modal}
              user={user}
              onLogin={(u) => {
                setUser(u);
                setAccountError("");
              }}
              onClose={() => setModal(null)}
            />
          )}
        </Modal>
      )}
    </div>
  );
}
