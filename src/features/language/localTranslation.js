import {
  ANALYSIS_LIMIT,
  JAPANESE,
  LanguageError,
  normalizeText,
  splitSentences,
  translationInputError,
} from "./languageText";
import { extractJapanese } from "./japaneseText";
import { translateWeather } from "./weatherTranslation";

const PAD = 0;
const UNKNOWN = 1;
const BOS = 2;
const EOS = 3;
const TO_VI = 4;
const TO_JA = 5;
const FIRST_PIECE = 6;

export function encodePieces(text, ids) {
  const pieces = Array.from("▁" + normalizeText(text).replaceAll(" ", "▁"));
  for (;;) {
    let rank = Infinity;
    let index = -1;
    for (let i = 0; i < pieces.length - 1; i++) {
      const id = ids.get(pieces[i] + pieces[i + 1]);
      if (id !== undefined && id < rank) {
        rank = id;
        index = i;
      }
    }
    if (index < 0) break;
    pieces.splice(index, 2, pieces[index] + pieces[index + 1]);
  }
  const result = [];
  for (const piece of pieces) {
    const id = ids.get(piece) ?? UNKNOWN;
    if (id !== UNKNOWN || result.at(-1) !== UNKNOWN) result.push(id);
  }
  return result;
}

function sentenceKey(text, language) {
  const normalized = normalizeText(text);
  return language === "ja"
    ? normalized
        .replace(/[\s、,]/gu, "")
        .replace(/[。.]$/u, "")
        .replace(/か\?$/u, "か")
    : normalized.toLocaleLowerCase("vi").replace(/\.$/u, "");
}

function indexMemory(pairs) {
  const memory = { ja: new Map(), vi: new Map() };
  for (const [ja, vi] of pairs) {
    const j = sentenceKey(ja, "ja");
    const v = sentenceKey(vi, "vi");
    if (!memory.ja.has(j)) memory.ja.set(j, vi);
    if (!memory.vi.has(v)) memory.vi.set(v, ja);
  }
  return memory;
}

function indexReferences(data) {
  const { sentences = data, causes = [], effects = [], polite = [] } = data;
  return {
    sentences: indexMemory(sentences),
    causes: indexMemory(causes),
    effects: indexMemory(effects),
    polite: indexMemory(polite),
  };
}

function translateCause(source, direction, references) {
  const input = normalizeText(source);
  const split =
    direction === "ja"
      ? input.match(/^(.+?)(?:ので|から)[、,]?\s*(.+)$/u)
      : input.match(/^vì\s+(.+?)\s*,?\s+nên\s+(.+)$/iu);
  if (!split) return "";
  const cause = references.causes[direction].get(
    sentenceKey(split[1], direction),
  );
  const effect = references.effects[direction].get(
    sentenceKey(split[2], direction),
  );
  if (!cause || !effect) return "";
  return direction === "ja"
    ? `Vì ${cause} nên ${effect}.`
    : `${cause}ので、${effect}。`;
}

function translatePolite(source, direction, references) {
  const key = sentenceKey(source, direction);
  const normalized =
    direction === "ja"
      ? key.replace(/て頂きます$/u, "ていただきます")
      : key.replace(/^(?:tôi\s+)?xin phép\s+(?:được\s+)?/u, "xin phép ");
  return references.polite[direction].get(normalized) ?? "";
}

function prediction(logits, blocked) {
  let best = EOS;
  let max = -Infinity;
  for (let i = 0; i < logits.length; i++) {
    if (
      i !== PAD &&
      i !== BOS &&
      i !== TO_VI &&
      i !== TO_JA &&
      !blocked[i] &&
      logits[i] > max
    ) {
      max = logits[i];
      best = i;
    }
  }
  let denominator = 0;
  for (const value of logits) denominator += Math.exp(value - max);
  return { id: best, logProbability: -Math.log(denominator) };
}

function repeats(output) {
  for (
    let size = 3;
    size <= Math.min(8, Math.floor(output.length / 2));
    size++
  ) {
    const tail = output.slice(-size);
    if (
      tail.every(
        (token, index) => token === output[output.length - 2 * size + index],
      )
    )
      return true;
  }
  return false;
}

function japanesePunctuation(text) {
  return text.replace(/\?/gu, "？").replace(/!/gu, "！").replace(/\.$/u, "。");
}

function splitClauses(source, direction) {
  const separator =
    direction === "ja"
      ? /[、；;]|(?<!\d),|,(?!\d)/u
      : /[；;]|(?<!\d),|,(?!\d)/u;
  const parts = source
    .split(separator)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length > 1 &&
    parts.length <= 5 &&
    parts.every((part) => part.length >= 4)
    ? parts
    : [];
}

export function createTranslator(ort, loadJson, loadSession) {
  const memory = () => loadJson("sentences.json").then(indexReferences);
  let memoryIndex;
  let models;
  const openModels = async () => {
    const { tokens, maxTokens } = await loadJson("tokenizer.json");
    const sessions = await Promise.allSettled([
      loadSession("encoder.onnx"),
      loadSession("decoder.onnx"),
    ]);
    const failure = sessions.find(({ status }) => status === "rejected");
    if (failure) {
      await Promise.allSettled(
        sessions.flatMap(({ value }) => (value ? [value.release()] : [])),
      );
      throw failure.reason;
    }
    const [{ value: encoder }, { value: decoder }] = sessions;
    return {
      tokens,
      maxTokens,
      encoder,
      decoder,
      ids: new Map(
        tokens.slice(FIRST_PIECE).map((piece, i) => [piece, i + FIRST_PIECE]),
      ),
      blocked: {
        ja: tokens.map((piece) => JAPANESE.test(piece)),
        vi: tokens.map((piece) =>
          /[đĐ]|\p{Script=Latin}\p{M}/u.test(piece.normalize("NFD")),
        ),
      },
    };
  };
  const loadModels = () => {
    models ??= openModels().catch((error) => {
      models = undefined;
      throw error;
    });
    return models;
  };

  const tokenTensor = (ids, count) =>
    new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, count]);

  async function translateSentence(source, direction) {
    const { encoder, decoder, ids, tokens, maxTokens, blocked } =
      await loadModels();
    const encoded = encodePieces(source, ids);
    const known = encoded.filter((id) => id !== UNKNOWN).length;
    if (known < 2 || known < encoded.length * 0.82)
      return { source, issue: "Mô hình chưa nhận đủ từ trong câu này." };
    if (encoded.length + 2 > maxTokens)
      return {
        source,
        issue: "Câu này quá dài. Hãy chia thành các câu ngắn hơn.",
      };

    const input = tokenTensor(
      [direction === "ja" ? TO_VI : TO_JA, ...encoded, EOS],
      encoded.length + 2,
    );
    const context = await encoder
      .run({ source: input })
      .finally(() => input.dispose());
    const output = [];
    let state = context.state;
    let ended = false;
    let logProbability = 0;
    try {
      for (let i = 0; i < Math.min(maxTokens, encoded.length * 3 + 10); i++) {
        const token = tokenTensor([output.at(-1) ?? BOS], 1);
        const result = await decoder
          .run({ token, memory: context.memory, state })
          .finally(() => token.dispose());
        state.dispose();
        state = result.next_state;
        const next = prediction(result.logits.data, blocked[direction]);
        result.logits.dispose();
        if (next.id === EOS) {
          ended = true;
          break;
        }
        if (next.id === UNKNOWN) break;
        output.push(next.id);
        logProbability += next.logProbability;
        if (repeats(output)) break;
      }
    } finally {
      context.memory.dispose();
      state.dispose();
    }
    let text = output
      .map((id) => tokens[id])
      .join("")
      .replaceAll("▁", " ")
      .trim();
    const confidence = Math.exp(logProbability / Math.max(1, output.length));
    const mixedVietnamese = /(?<!\p{Script=Latin})(?:đ|[a-z]+\p{M})/u.test(
      text.normalize("NFD"),
    );
    const wrongLanguage =
      direction === "ja"
        ? JAPANESE.test(text)
        : !JAPANESE.test(text) || mixedVietnamese;
    const tooShort =
      encoded.length >= 16 && output.length < encoded.length * 0.2;
    if (!text || wrongLanguage || tooShort || !ended || confidence < 0.27)
      return { source, issue: "Chưa có bản dịch đủ rõ cho câu này." };
    if (direction === "vi") text = japanesePunctuation(text);
    return { source, text, method: confidence < 0.69 ? "uncertain" : "model" };
  }

  async function translateOne(source, direction, references) {
    const known = references.sentences[direction].get(
      sentenceKey(source, direction),
    );
    if (known)
      return {
        source,
        text: direction === "vi" ? japanesePunctuation(known) : known,
        method: "example",
      };
    const linked =
      translateWeather(source, direction) ||
      translatePolite(source, direction, references) ||
      translateCause(source, direction, references);
    return linked
      ? { source, text: linked, method: "grammar" }
      : translateSentence(source, direction);
  }

  return async (text, direction, document = false) => {
    const sourceText = document ? extractJapanese(text) : text;
    const error = translationInputError(
      sourceText,
      direction,
      document ? ANALYSIS_LIMIT : undefined,
    );
    if (error) throw new LanguageError(error);
    const sentences = splitSentences(sourceText, direction);
    const maxSentences = document ? 80 : 20;
    if (sentences.length > maxSentences)
      throw new LanguageError(
        `Hãy chia văn bản thành các lượt tối đa ${maxSentences} câu.`,
      );
    memoryIndex ??= memory().catch(() => {
      memoryIndex = undefined;
      return indexReferences([]);
    });
    const references = await memoryIndex;
    const results = [];
    for (const source of sentences) {
      const result = await translateOne(source, direction, references);
      if (result.issue) {
        const parts = [];
        for (const part of splitClauses(source, direction)) {
          const piece = await translateOne(part, direction, references);
          if (piece.text) parts.push(piece);
        }
        if (parts.length) {
          results.push({
            source,
            issue: "Chưa dịch trọn câu. Các vế dịch được hiển thị bên dưới.",
            parts,
          });
          continue;
        }
      }
      results.push(result);
    }
    return results;
  };
}
