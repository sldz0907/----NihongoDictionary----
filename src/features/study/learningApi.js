import { request, authPost } from "../../shared/apiClient";
const base = "/learning";
export const learning = {
  decks: () => request(base + "/decks"),
  saveDeck: (data, id) =>
    authPost(base + "/decks" + (id ? "/" + id : ""), data, id ? "PUT" : "POST"),
  deleteDeck: (id) => authPost(base + "/decks/" + id, {}, "DELETE"),
  cards: (id, page = 1) =>
    request(`${base}/decks/${id}/cards?page=${page}&size=50`),
  saveCard: (deck, card, id) =>
    id
      ? authPost(`${base}/cards/${id}`, { deckId: deck, card }, "PUT")
      : authPost(`${base}/decks/${deck}/cards`, card),
  deleteCard: (id) => authPost(`${base}/cards/${id}`, {}, "DELETE"),
  export: (id) => request(`${base}/decks/${id}/export`),
  import: (id, csv) => authPost(`${base}/decks/${id}/import`, { csv }),
  due: (deckId, lastCardId) => {
    const query = new URLSearchParams();
    if (deckId) query.set("deckId", deckId);
    if (lastCardId) query.set("lastCardId", lastCardId);
    return request(`${base}/due?${query}`);
  },
  review: (id, data) => authPost(`${base}/cards/${id}/review`, data),
  stats: (deckId) =>
    request(base + "/stats" + (deckId ? "?deckId=" + deckId : "")),
};
