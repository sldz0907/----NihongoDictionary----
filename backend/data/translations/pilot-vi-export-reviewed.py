"""Match individually checked sample meanings to stable JMdict sense IDs."""

import argparse
import csv
import json
from pathlib import Path

IMPORT_FIELDS = ["entry_key", "sense_key", "fingerprint", "vi_text", "status", "model"]


def export_reviewed(selection, sample, output):
    records = json.loads(selection.read_text(encoding="utf-8"))["records"]
    matches = {}
    for row in records:
        key = (row["muc_tu"], row["cach_doc"], row["nghia_anh"])
        matches.setdefault(key, []).append(row)
    approved = []
    seen = set()
    with sample.open(encoding="utf-8-sig", newline="") as source:
        for item in csv.DictReader(source, delimiter="\t"):
            key = (item["muc_tu"], item["cach_doc"], item["nghia_anh"])
            rows = matches.get(key, [])
            if len(rows) != 1 or key in seen or not item["vi_text"].strip():
                raise ValueError(f"Expected exactly one matching sense for {key!r}")
            seen.add(key)
            approved.append({**rows[0], "vi_text": item["vi_text"], "status": "reviewed", "model": "kotoba-sample/codex-reviewed"})
    with output.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=IMPORT_FIELDS, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(approved)
    print(f"Sample: {len(approved)} individually checked senses in {len({r['entry_key'] for r in approved})} entries")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("selection", type=Path)
    parser.add_argument("sample", type=Path)
    parser.add_argument("output", type=Path)
    opts = parser.parse_args()
    export_reviewed(opts.selection, opts.sample, opts.output)
