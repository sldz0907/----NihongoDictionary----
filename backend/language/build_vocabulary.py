"""Export common JMdict entries for local lookup of words recognized in images."""

import argparse
import csv
import json
from pathlib import Path
import re
import unicodedata

from lesson_pairs import GODAN, verb_forms


ROOT = Path(__file__).resolve().parents[2]
WORD = re.compile(r"[一-龯々ぁ-ゖァ-ヺー]{2,}|[一-龯々]")


def read_reviews(directory):
    with (directory / "pilot-vi-reviewed-sample.tsv").open(encoding="utf-8-sig", newline="") as file:
        pilot = {(row["muc_tu"], row["cach_doc"]): row["vi_text"]
                 for row in csv.DictReader(file, delimiter="\t") if row["vi_text"]}
    with (directory / "vi-reviewed-search-fix.csv").open(encoding="utf-8-sig", newline="") as file:
        reviewed = {}
        for row in csv.DictReader(file):
            if row["status"] == "reviewed" and row["vi_text"]:
                reviewed.setdefault(row["entry_key"], row["vi_text"])
    return pilot, reviewed


def inflections(word, pos):
    if "v5k-s" in pos and word.endswith("く"):
        group = "iku"
    elif "vk" in pos and word == "来る":
        group = "kuru"
    elif any(tag.startswith("v1") for tag in pos) and word.endswith("る"):
        group = "ichidan"
    elif any(tag.startswith("v5") and not tag.endswith("-i") for tag in pos) and word[-1] in GODAN:
        group = "godan"
    elif any(tag.startswith("vs") for tag in pos):
        group = "suru"
        if not word.endswith("する"):
            word += "する"
    else:
        return []
    form = verb_forms(word, group)
    return [word, form["te"], form["past"], form["negative"] + "ない", form["negative"] + "なければ",
            *[form["stem"] + ending for ending in ("ます", "ました", "ません", "ませんでした", "たい", "たくない")]]


def entry(row, pilot, reviewed):
    writing, readings = row["kanji"], row["kana"]
    common = [item["text"] for item in writing + readings if item["common"]]
    if not common and row["id"] not in reviewed:
        return None
    raw_word = next((item["text"] for item in writing if item["common"]),
                    writing[0]["text"] if writing else readings[0]["text"])
    possible = [item for item in readings if "*" in item["appliesToKanji"] or raw_word in item["appliesToKanji"] or not writing]
    raw_reading = next((item["text"] for item in possible if item["common"]),
                       possible[0]["text"] if possible else readings[0]["text"])
    word, reading = (unicodedata.normalize("NFKC", value) for value in (raw_word, raw_reading))
    if not WORD.fullmatch(word):
        return None
    senses = [sense for sense in row["sense"] if "prt" not in sense["partOfSpeech"]]
    if not senses:
        return None
    pos = {tag for sense in senses for tag in sense["partOfSpeech"]}
    vietnamese = reviewed.get(row["id"]) or pilot.get((raw_word, raw_reading))
    english = [gloss["text"] for gloss in senses[0]["gloss"] if gloss["lang"] == "eng"]
    if not vietnamese and not english:
        return None
    forms = [word, *inflections(word, pos)]
    for alternate in [reading, *common]:
        alternate = unicodedata.normalize("NFKC", alternate)
        if WORD.fullmatch(alternate):
            forms.append(alternate)
    example_count = sum(len(sense.get("examples", [])) for sense in senses)
    record = [word, reading, vietnamese or ", ".join(english[:2]), list(dict.fromkeys(forms)), "vi" if vietnamese else "en"]
    return record, example_count


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("jmdict", type=Path, help="Full JMdict examples JSON used by Kotoba.")
    parser.add_argument("--reviews", type=Path, default=ROOT / "backend/data/translations/reviewed")
    parser.add_argument("--output", type=Path, default=ROOT / "public/language/vocabulary.json")
    args = parser.parse_args()
    pilot, reviewed = read_reviews(args.reviews)
    with (ROOT / "backend/language/lesson-sentences.tsv").open(encoding="utf-8", newline="") as file:
        practice = "\n".join(source for source, _ in csv.reader(file, delimiter="\t"))
    data = json.loads(args.jmdict.read_text(encoding="utf-8-sig"))
    if data.get("commonOnly"):
        parser.error("Use the full JMdict used by the dictionary.")
    candidates = [item for row in data["words"] if (item := entry(row, pilot, reviewed))]
    candidates.sort(key=lambda item: (item[0][4] == "vi", practice.count(item[0][0]), item[1]), reverse=True)
    index = {}
    for record, _ in candidates:
        index.setdefault(record[0], record)
        if len(index) == 6_500:
            break
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(list(index.values()), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(index)} JMdict entries written to {args.output.name}")


if __name__ == "__main__":
    main()
