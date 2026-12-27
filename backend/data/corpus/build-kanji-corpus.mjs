import fs from "node:fs";
import path from "node:path";
import {hash,read,atomic} from "./dictionary-pipeline.mjs";

const [input, output, stateDirectory] = process.argv.slice(2);
if (!input || !output) {
  throw new Error("Usage: node backend/data/corpus/build-kanji-corpus.mjs <kanjidic2.json> <output.json> [translation-state-directory]");
}

const data = JSON.parse(fs.readFileSync(input, "utf8"));
const source = {
  code: "kanjidic2",
  name: "KANJIDIC2 · EDRDG",
  url: "https://www.edrdg.org/edrdg/licence.html",
  license: "CC BY-SA 4.0",
  attribution: "KANJIDIC2 © EDRDG, chuyển từ JSON của scriptin/jmdict-simplified; trích cách đọc, Hán Việt và số nét.",
};
const cacheFile=stateDirectory && path.join(stateDirectory,"translations.json");
const cache=cacheFile && fs.existsSync(cacheFile) ? read(cacheFile) : {};
const jobs=[];
const kanji = data.characters.map((entry) => {
  const readings = entry.readingMeaning?.groups.flatMap((group) => group.readings) ?? [];
  const values = (type) => [...new Set(
    readings.filter((reading) => reading.type === type).map((reading) => reading.value.normalize("NFC")),
  )];
  const meanings=(entry.readingMeaning?.groups??[]).flatMap(g=>g.meanings??[]).filter(m=>m.lang==="en").map(m=>m.value);
  const context={entry:entry.literal,readings:values("ja_on").concat(values("ja_kun")),sense:{gloss:meanings.map(text=>({lang:"eng",text}))}};
  const fingerprint=hash(context),key=`kanji/${entry.literal}/${fingerprint}`,translated=cache[key];
  const usable=translated && translated.fingerprint===fingerprint && ["reviewed","translated"].includes(translated.status);
  if(meanings.length) jobs.push({key,entry:entry.literal,fingerprint,context,status:usable?translated.status:"pending"});
  return {
    character: entry.literal,
    ...(usable?{meaningsVi:[translated.text]}:{}),
    meaningsEn: (entry.readingMeaning?.groups ?? []).flatMap(g => g.meanings ?? []).filter(m => m.lang === "en").map(m => m.value),
    on: values("ja_on"),
    kun: values("ja_kun"),
    hanViet: values("vietnam").join(" · ") || null,
    strokes: entry.misc.strokeCounts[0] ?? null,
  };
});
const batch = {
  source: source.code,
  version: `KANJIDIC2 ${data.dictDate} · Kotoba full Kanji v2`,
  sources: [source],
  entries: [],
  kanji,
};
fs.writeFileSync(output, JSON.stringify(batch) + "\n");
if(stateDirectory) atomic(path.join(stateDirectory,"jobs.json"),jobs);
console.log(`${kanji.length} Kanji records; ${jobs.length} translation jobs`);
