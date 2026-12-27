"""Extra aligned everyday utterances from MASSIVE, TALPCo and Tatoeba."""

import bz2
from collections import defaultdict
import json
import re
import tarfile


def massive_pairs(source):
    def utterances(archive, locale):
        with archive.extractfile(f"1.0/data/{locale}.jsonl") as file:
            for line in file:
                item = json.loads(line)
                if any(slot["method"] == "localization" for slot in item.get("slot_method", [])):
                    continue
                reviews = item.get("judgments", [])
                if reviews and not any(review["grammar_score"] >= 3 and review["intent_score"] >= 1 for review in reviews):
                    continue
                yield str(item["id"]), (item["partition"], item["utt"].strip())

    groups = {name: [] for name in ("train", "dev", "test")}
    with tarfile.open(source / "amazon-massive-dataset-1.0.tar.gz", "r:gz") as archive:
        japanese = dict(utterances(archive, "ja-JP"))
        for key, (split, vietnamese) in utterances(archive, "vi-VN"):
            if key in japanese and japanese[key][0] == split:
                groups[split].append((japanese[key][1], vietnamese[:1].upper() + vietnamese[1:]))
    return groups


def talpco_pairs(source):
    def sentences(path):
        for line in (source / path).read_text(encoding="utf-8-sig").splitlines():
            key, tab, sentence = line.partition("\t")
            if tab and key.isdigit() and sentence.strip():
                yield key, sentence

    japanese = dict(sentences("talpco-jpn.txt"))
    ideographs = r"[一-龯々ぁ-ゖァ-ヺー。、！？]"
    for key, vietnamese in sentences("talpco-vie.txt"):
        if key in japanese:
            yield re.sub(rf"(?<={ideographs})\s+(?={ideographs})", "", japanese[key]), vietnamese


def sentence_records(source, language):
    with bz2.open(source / f"{language}_sentences_detailed.tsv.bz2", "rt", encoding="utf-8") as file:
        rows = (line.rstrip("\n").split("\t") for line in file)
        return {row[0]: (row[2], row[3]) for row in rows if len(row) == 6 and row[3] not in ("", r"\N")}


def tatoeba_pivot(source):
    def aligned(language, records, accepted=None):
        links = defaultdict(set)
        with bz2.open(source / f"{language}-eng_links.tsv.bz2", "rt", encoding="utf-8") as file:
            for line in file:
                origin, translation = line.split()
                if origin in records and (accepted is None or translation in accepted):
                    links[translation].add(origin)
        return links

    vi = sentence_records(source, "vie")
    vi_links = aligned("vie", vi)
    ja = sentence_records(source, "jpn")
    ja_links = aligned("jpn", ja, vi_links)
    pairs, credits = [], {}
    for english_id in sorted(ja_links, key=int):
        j_ids, v_ids = ja_links[english_id], vi_links[english_id]
        # Ambiguous pivots frequently collect different registers or pronouns.
        if len(j_ids) != 1 or len(v_ids) != 1:
            continue
        j_id, v_id = next(iter(j_ids)), next(iter(v_ids))
        japanese, ja_owner = ja[j_id]
        vietnamese, vi_owner = vi[v_id]
        pairs.append((japanese, vietnamese))
        credits[j_id], credits[v_id] = ja_owner, vi_owner
    return pairs, credits
