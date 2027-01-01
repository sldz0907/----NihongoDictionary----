import { useState, useEffect } from "react";
const paths = {
  search: "/dictionary",
  grammar: "/grammar",
  translate: "/translate",
  analysis: "/analysis",
  profile: "/account",
  login: "/login",
  decks: "/decks",
  review: "/review",
};
export function readRoute() {
  const decode = (value) => {
    try {
      return decodeURIComponent(value);
    } catch {
      return "__invalid__";
    }
  };
  const parts = window.location.pathname.split("/").filter(Boolean);
  if (!parts.length) return { page: "search" };
  if (parts[0] === "dictionary" && parts[1] === "kanji")
    return { page: "search" };
  if (parts[0] === "grammar" && parts.length === 2)
    return { page: "grammarDetail", id: decode(parts[1]) };
  if (parts[0] === "kanji" && parts.length === 2)
    return { page: "kanji", id: decode(parts[1]) };
  if (parts[0] === "words" && parts.length === 2)
    return {
      page: "detail",
      id: decode(parts[1]),
      target: history.state?.wordTarget,
    };
  if (parts[0] === "decks" && parts.length === 2)
    return { page: "decks", id: decode(parts[1]) };
  if (parts[0] === "review" && parts.length === 2)
    return { page: "review", id: decode(parts[1]) };
  const page = Object.keys(paths).find(
    (k) => paths[k] === "/" + parts.join("/"),
  );
  return { page: page || "notfound" };
}
export function useAppRoute() {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    const pop = () => setRoute(readRoute());
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);
  function navigate(page, id, replace = false, target) {
    let url =
      page === "kanji"
        ? `/kanji/${encodeURIComponent(id)}`
        : page === "detail"
          ? `/words/${encodeURIComponent(id)}`
          : page === "grammarDetail"
            ? `/grammar/${encodeURIComponent(id)}`
            : page === "decks" && id
              ? `/decks/${encodeURIComponent(id)}`
              : page === "review" && id
                ? `/review/${encodeURIComponent(id)}`
                : paths[page] || "/dictionary";
    const params = new URLSearchParams(window.location.search);
    if (page === "kanji" && window.location.pathname.startsWith("/words/"))
      params.set(
        "from",
        decodeURIComponent(window.location.pathname.split("/")[2]),
      );
    else if (page !== "kanji") params.delete("from");
    if (params.size) url += `?${params}`;
    const state = target && page === "detail" ? { wordTarget: target } : {};
    history[replace ? "replaceState" : "pushState"](state, "", url);
    setRoute(readRoute());
  }
  return [route, navigate];
}
