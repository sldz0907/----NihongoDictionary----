"""Draft JMdict gloss translations locally, one output per stable sense.

select reads the same release used to produce jobs.json; optional JMdict XML
only contributes source priority tags. translate can resume in its output folder.
"""

import argparse
import csv
import gzip
import hashlib
import json
import os
import re
import time
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

MODEL = "Helsinki-NLP/opus-mt-en-vi"
CONFIG = "vi-sense-en-glosses-semicolon-v1"
IMPORT_FIELDS = ["entry_key", "sense_key", "fingerprint", "vi_text", "status", "model"]
REVIEW_FIELDS = ["muc_tu", "cach_doc", "thu_tu_nghia", "tu_loai", "nhom_nghia", "nghia_anh", *IMPORT_FIELDS, "can_ra"]


def write_json(path, value):
    temp = path.with_suffix(path.suffix + ".part")
    temp.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temp.replace(path)


def read_priority(path):
    if path is None:
        return {}
    priorities = {}
    open_xml = gzip.open if path.suffix == ".gz" else open
    with open_xml(path, "rb") as stream:
        parser = ET.iterparse(stream, events=("start", "end"))
        _, root = next(parser)
        for event, entry in parser:
            if event != "end" or entry.tag != "entry":
                continue
            key = entry.findtext("ent_seq")
            tags = {tag.text for tag in entry.findall(".//ke_pri") + entry.findall(".//re_pri")}
            ranks = [int(tag[2:]) for tag in tags if tag and re.fullmatch(r"nf\d{2}", tag)]
            primary = len(tags & {"ichi1", "news1", "gai1", "spec1"})
            if ranks or primary:
                priorities[key] = (min(ranks, default=99), -primary)
            root.remove(entry)
    if len(priorities) < 3000:
        raise ValueError("JMdict XML does not contain the expected priority tags")
    return priorities


def select(args):
    jm = json.loads(args.jmdict.read_text(encoding="utf-8-sig"))
    jobs_by_id = {}
    for job in json.loads(args.jobs.read_text(encoding="utf-8-sig")):
        if any(g["lang"] == "eng" and g["text"].strip() for g in job["context"]["sense"]["gloss"]):
            jobs_by_id.setdefault(str(job["entry"]), []).append(job)
    priorities = read_priority(args.priority_xml)
    words = [w for w in jm["words"] if w["id"] in jobs_by_id and any(form["common"] for form in w["kanji"] + w["kana"])]

    def rank(word):
        examples = sum(len(sense.get("examples", [])) for sense in word["sense"])
        return (*priorities.get(word["id"], (99, 0)), -examples, int(word["id"]))

    words.sort(key=rank)
    chosen = words[: args.limit]
    if len(chosen) != args.limit:
        raise ValueError(f"Only {len(chosen)} eligible JMdict entries")
    records = []
    for word in chosen:
        display = next((f["text"] for f in word["kanji"] if f["common"]), None)
        reading = next((f["text"] for f in word["kana"] if f["common"]), word["kana"][0]["text"])
        for index, job in enumerate(jobs_by_id[word["id"]], 1):
            sense = job["context"]["sense"]
            glosses = list(dict.fromkeys(g["text"].strip() for g in sense["gloss"] if g["lang"] == "eng" and g["text"].strip()))
            records.append({
                "entry_key": word["id"], "sense_key": job["sense"], "fingerprint": job["fingerprint"],
                "muc_tu": display or (word["kanji"][0]["text"] if word["kanji"] else reading), "cach_doc": reading,
                "thu_tu_nghia": index, "tu_loai": ", ".join(sense["pos"]), "nhom_nghia": ", ".join(sense["field"]),
                "nghia_anh": "; ".join(glosses),
            })
    with args.jmdict.open("rb") as handle:
        source_hash = hashlib.file_digest(handle, "sha256").hexdigest()
    selection = {
        "source_version": jm["version"], "source_date": jm["dictDate"],
        "source_sha256": source_hash,
        "selection": "JMdict common forms ordered by XML nf/priority, example coverage and entry ID" if priorities else "JMdict common forms ordered by example coverage and entry ID",
        "entries": len(chosen), "senses": len(records), "records": records,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    write_json(args.output, selection)
    print(f"Selected {len(chosen)} entries, {len(records)} senses; priority XML coverage: {len(priorities)}", flush=True)


def checks(source, result, field):
    flags = []
    if re.sub(r"\W+", "", source.casefold()) == re.sub(r"\W+", "", result.casefold()):
        flags.append("giống nghĩa Anh")
    if result.isascii():
        flags.append("không dấu / tên riêng")
    if source.count(";") != result.count(";"):
        flags.append("kiểm tra các diễn giải cùng nghĩa")
    if field:
        flags.append("thuật ngữ")
    if len(source.split()) < 3:
        flags.append("nghĩa Anh ngắn")
    return "; ".join(flags)


def export_csv(path, rows, fields, encoding):
    temp = path.with_suffix(".csv.part")
    with temp.open("w", encoding=encoding, newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)
    temp.replace(path)


def translate(args):
    import ctranslate2
    from transformers import MarianTokenizer

    selected = json.loads(args.selection.read_text(encoding="utf-8"))
    revision = args.revision.read_text(encoding="ascii").strip()
    if not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise ValueError("Model must have a pinned Hugging Face revision")
    tokenizer = MarianTokenizer.from_pretrained(str(args.tokenizer), local_files_only=True)
    prefix = ">>vie<< "
    if prefix.strip() not in tokenizer.supported_language_codes:
        raise ValueError("Local Marian tokenizer does not have the Vietnamese target tag")
    worker = ctranslate2.Translator(str(args.model), device="cpu", compute_type="int8", intra_threads=args.threads)
    args.output.mkdir(parents=True, exist_ok=True)
    cache_path = args.output / "translated-cache.json"
    model_id = f"{MODEL}@{revision}:{CONFIG}"
    cache = json.loads(cache_path.read_text(encoding="utf-8")) if cache_path.exists() else {"model": model_id, "items": {}}
    if cache["model"] != model_id:
        raise ValueError("Output folder contains a checkpoint for another model/configuration")
    translations = cache["items"]
    inputs = list(dict.fromkeys(r["nghia_anh"] for r in selected["records"]))
    pending = [text for text in inputs if text not in translations]
    limit = len(pending) if args.max_inputs is None else min(args.max_inputs, len(pending))
    start = time.monotonic()
    for offset in range(0, limit, args.batch):
        chunk = pending[offset : min(offset + args.batch, limit)]
        sources = [tokenizer.convert_ids_to_tokens(tokenizer.encode(prefix + text)) for text in chunk]
        outputs = worker.translate_batch(sources, beam_size=3, max_batch_size=args.batch, max_decoding_length=128)
        for source, output in zip(chunk, outputs, strict=True):
            result = tokenizer.decode(tokenizer.convert_tokens_to_ids(output.hypotheses[0]), skip_special_tokens=True)
            result = re.sub(r"\s+", " ", result.strip())
            # Keep unusual results for reviewers, but reject structurally unusable ones.
            if not result or "\x00" in result or len(result) > 1000:
                continue
            translations[source] = result
        processed = min(offset + args.batch, limit)
        if (offset // args.batch + 1) % 8 == 0 or processed == limit:
            write_json(cache_path, cache)
            print(f"Inputs {processed}/{limit}; cached {len(translations)}/{len(inputs)}; {time.monotonic() - start:.1f}s", flush=True)
    rows = []
    for record in selected["records"]:
        result = translations.get(record["nghia_anh"])
        if result:
            rows.append({**record, "vi_text": result, "status": "draft", "model": model_id,
                         "can_ra": checks(record["nghia_anh"], result, record["nhom_nghia"])})
    # Excel/Sheets can interpret formula-like strings from source glosses as formulas.
    review = []
    for row in rows:
        review.append({key: "'" + v if isinstance(v, str) and v.startswith(("=", "+", "-", "@")) else v for key, v in row.items()})
    export_csv(args.output / "nhap-nghia-viet.csv", rows, IMPORT_FIELDS, "utf-8")
    export_csv(args.output / "ra-soat-anh-viet.csv", review, REVIEW_FIELDS, "utf-8-sig")
    counts = Counter(row["entry_key"] for row in rows)
    expected = Counter(row["entry_key"] for row in selected["records"])
    summary = {k: v for k, v in selected.items() if k != "records"}
    summary.update({"model": model_id, "compute_type": "cpu/int8", "unique_inputs": len(inputs),
                    "translated_entries": len(counts), "fully_drafted_entries": sum(counts[key] == n for key, n in expected.items()),
                    "translated_senses": len(rows), "missing_senses": len(selected["records"]) - len(rows),
                    "senses_flagged_for_review": sum(bool(r["can_ra"]) for r in rows),
                    "elapsed_seconds_this_run": round(time.monotonic() - start, 2)})
    write_json(args.output / "manifest.json", summary)
    print(json.dumps(summary, ensure_ascii=True), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    select_cmd = commands.add_parser("select")
    for key in ("jmdict", "jobs", "output"):
        select_cmd.add_argument("--" + key, type=Path, required=True)
    select_cmd.add_argument("--priority-xml", type=Path)
    select_cmd.add_argument("--limit", type=int, default=3000)
    translate_cmd = commands.add_parser("translate")
    for key in ("selection", "tokenizer", "model", "revision", "output"):
        translate_cmd.add_argument("--" + key, type=Path, required=True)
    translate_cmd.add_argument("--batch", type=int, default=32)
    translate_cmd.add_argument("--threads", type=int, default=min(6, os.cpu_count() or 1))
    translate_cmd.add_argument("--max-inputs", type=int)
    options = parser.parse_args()
    if options.action == "select":
        select(options)
    else:
        translate(options)
