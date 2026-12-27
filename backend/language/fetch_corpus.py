"""Download the public parallel corpora used for local training."""

import argparse
from pathlib import Path
from shutil import copyfileobj
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parents[2]
ALT = "https://www2.nict.go.jp/astrec-att/member/mutiyama/ALT"
TATOEBA = "https://downloads.tatoeba.org/exports/per_language"
SOURCES = [
    *(f"{ALT}/{name}" for name in ("ALT-Parallel-Corpus-20191206.zip", "URL-train.txt", "URL-dev.txt", "URL-test.txt")),
    f"{TATOEBA}/jpn/jpn-vie_links.tsv.bz2",
    f"{TATOEBA}/jpn/jpn_sentences_detailed.tsv.bz2",
    f"{TATOEBA}/vie/vie_sentences_detailed.tsv.bz2",
]
EXPANDED = {
    "amazon-massive-dataset-1.0.tar.gz": "https://amazon-massive-nlu-dataset.s3.amazonaws.com/amazon-massive-dataset-1.0.tar.gz",
    "talpco-jpn.txt": "https://raw.githubusercontent.com/matbahasa/TALPCo/master/jpn/data_jpn.txt",
    "talpco-vie.txt": "https://raw.githubusercontent.com/matbahasa/TALPCo/master/vie/data_vie.txt",
    "jpn-eng_links.tsv.bz2": f"{TATOEBA}/jpn/jpn-eng_links.tsv.bz2",
    "vie-eng_links.tsv.bz2": f"{TATOEBA}/vie/vie-eng_links.tsv.bz2",
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / ".kotoba-dev/language")
    parser.add_argument("--expanded", action="store_true", help="Download additional everyday parallel text.")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    files = {url.rsplit("/", 1)[1]: url for url in SOURCES}
    if args.expanded:
        files.update(EXPANDED)
    for name, url in files.items():
        target = args.output / name
        if target.exists():
            continue
        pending = target.with_suffix(target.suffix + ".part")
        print(f"Downloading {target.name}", flush=True)
        with urlopen(url, timeout=45) as response, pending.open("wb") as file:
            copyfileobj(response, file)
        pending.replace(target)


if __name__ == "__main__":
    main()
