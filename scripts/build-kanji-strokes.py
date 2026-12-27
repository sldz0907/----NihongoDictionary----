"""Build Kotoba's handwriting templates from KanjiVG and KANJIDIC2."""

import json
import re
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree

from svg.path import Move, parse_path


archive, kanjidic, output = map(Path, sys.argv[1:4])
characters = json.loads(kanjidic.read_text(encoding="utf-8"))["characters"]
grades = {1, 2, 3, 4, 5, 6, 8}
common = {entry["literal"] for entry in characters if entry["misc"].get("grade") in grades}
by_count = {}
with zipfile.ZipFile(archive) as source:
    for name in sorted(source.namelist()):
        match = re.search(r"/kanji/([0-9a-f]{5})\.svg$", name)
        if not match or (character := chr(int(match[1], 16))) not in common:
            continue
        root = ElementTree.fromstring(source.read(name))
        paths = [node.attrib["d"] for node in root.findall(".//{http://www.w3.org/2000/svg}path")]
        strokes = []
        for path in map(parse_path, paths):
            points = [
                segment.point(step / 5)
                for segment in path if not isinstance(segment, Move)
                for step in range(6)
            ]
            if points:
                strokes.append([[round(p.real, 1), round(p.imag, 1)] for p in points])
        if strokes:
            by_count.setdefault(len(strokes), []).append([character, strokes])

output.parent.mkdir(parents=True, exist_ok=True)
output.write_text(json.dumps(by_count, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(f"{sum(map(len, by_count.values()))} Kanji templates")
