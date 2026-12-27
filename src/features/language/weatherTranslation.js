import { normalizeText } from "./languageText";

const places = [
  ["ベトナム", "Việt Nam"],
  ["日本", "Nhật Bản"],
  ["ハノイ", "Hà Nội"],
  ["ホーチミン市", "TP. Hồ Chí Minh"],
  ["ダナン", "Đà Nẵng"],
  ["東京", "Tokyo"],
  ["大阪", "Osaka"],
  ["京都", "Kyoto"],
  ["北海道", "Hokkaido"],
];
const times = [
  ["今日", "hôm nay"],
  ["明日", "ngày mai"],
  ["今朝", "sáng nay"],
  ["今夜", "tối nay"],
  ["昨日", "hôm qua"],
];
const conditions = [
  [
    /^(?:(?:天気|外|気候)[がは])?寒くなって[、,]\s*/u,
    "trời trở lạnh",
    "寒くなって",
  ],
  [
    /^(?:(?:天気|外|気候)[がは])?暖かくなって[、,]\s*/u,
    "trời ấm lên",
    "暖かくなって",
  ],
  [
    /^(?:(?:天気|外|気候)[がは])?暑くなって[、,]\s*/u,
    "trời nóng lên",
    "暑くなって",
  ],
  [/^(?:外[がは])?寒くて[、,]\s*/u, "trời lạnh", "寒くて"],
  [/^(?:外[がは])?暑くて[、,]\s*/u, "trời nóng", "暑くて"],
  [/^雨が降って[、,]\s*/u, "trời mưa", "雨が降って"],
  [/^雪が降って[、,]\s*/u, "trời có tuyết", "雪が降って"],
  [/^晴れて[、,]\s*/u, "trời quang", "晴れて"],
  [/^曇って[、,]\s*/u, "trời nhiều mây", "曇って"],
];

function upperFirst(text) {
  return text.slice(0, 1).toLocaleUpperCase("vi") + text.slice(1);
}

function japaneseWeather(text) {
  let body = text;
  const place = places.find(
    ([ja]) => body.startsWith(`${ja}では`) || body.startsWith(`${ja}での`),
  );
  if (place) body = body.slice(place[0].length + 2).replace(/^[、,\s]+/u, "");
  const time = times.find(([ja]) => body.startsWith(ja));
  if (time) body = body.slice(time[0].length).replace(/^[はの]?[、,\s]*/u, "");
  const condition = conditions.find(([pattern]) => pattern.test(body));
  if (condition) body = body.replace(condition[0], "");
  const match = body.match(
    /^(最高気温|最低気温|気温)[はが]\s*(約|およそ)?\s*([+\-−]?\d{1,3}(?:[.,]\d{1,2})?)\s*(?:度(?:C)?|°\s*C)\s*(ぐらい|くらい|ほど|前後)?(?:です|でした|になります)?$/u,
  );
  if (!match) return "";
  const [, kind, before, value, after] = match;
  const type =
    kind === "最高気温"
      ? "nhiệt độ cao nhất"
      : kind === "最低気温"
        ? "nhiệt độ thấp nhất"
        : "nhiệt độ";
  const amount = `${type} ${before || after ? "khoảng " : ""}${value.replace(".", ",").replace("−", "-")}°C`;
  const setting = [place && `ở ${place[1]}`, time?.[1]]
    .filter(Boolean)
    .join(", ");
  const weather = condition ? `${condition[1]} và ${amount}` : amount;
  return upperFirst(`${setting ? `${setting}, ` : ""}${weather}.`);
}

function vietnameseWeather(text) {
  let body = text.toLocaleLowerCase("vi");
  const place = places.find(([, vi]) =>
    body.startsWith(`ở ${vi.toLocaleLowerCase("vi")}`),
  );
  if (place) body = body.slice(place[1].length + 2).replace(/^[,\s]+/u, "");
  const time = times.find(([, vi]) => body.startsWith(vi));
  if (time) body = body.slice(time[1].length).replace(/^[,\s]+/u, "");
  const condition = conditions.find(([, vi]) => body.startsWith(vi));
  if (condition)
    body = body.slice(condition[1].length).replace(/^[,\s]*(?:và\s+)?/u, "");
  const match = body.match(
    /^nhiệt độ(?:\s+(cao nhất|thấp nhất))?\s+(?:là\s+)?(khoảng\s+)?([+\-−]?\d{1,3}(?:[.,]\d{1,2})?)\s*(?:°\s*c|độ(?:\s*c)?)$/u,
  );
  if (!match) return "";
  const [, kind, approximate, value] = match;
  const type =
    kind === "cao nhất"
      ? "最高気温"
      : kind === "thấp nhất"
        ? "最低気温"
        : "気温";
  const setting = `${place ? `${place[0]}では、` : ""}${time ? `${time[0]}は、` : ""}`;
  return `${setting}${condition ? `${condition[2]}、` : ""}${type}は${value.replace(",", ".").replace("−", "-")}度${approximate ? "ぐらい" : ""}です。`;
}

export function translateWeather(source, direction) {
  const text = normalizeText(source).replace(/[。.！!]$/u, "");
  return direction === "ja" ? japaneseWeather(text) : vietnameseWeather(text);
}
