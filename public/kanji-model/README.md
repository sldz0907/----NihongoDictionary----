# DaKanji single-character recognizer

Character recognition powered by machine learning from Dariyooo (DaAppLab).
Copyright © 2021 CaptainDario. Distributed under the accompanying MIT license.

The unchanged ONNX graph and label file are from the
[DaKanji v2.0 release](https://github.com/dariyooo/DaKanji-Single-Kanji-Recognition/releases/tag/v2.0).

| File | SHA-256 |
| --- | --- |
| `char_classifier.onnx` | `2c8d334e1541720dd1f8603a9dc3ecd270842756c99fbe24ce2de3e925e1f4a7` |
| `char_classifier_labels.txt` | `a3b26bee5c6b37f3e76f802c8012c6b00c0dfbcda90de1a208d62386b2c6b3ba` |

The model authors credit the ETL Character Database (Electrotechnical
Laboratory, Japanese Technical Committee for Optical Character Recognition,
1973–1984) and KanjiVG for training data.

`common_kanji.txt` contains the same common-use character selection as
`kanji-strokes.json`. Use it as the optional fourth output argument to
`scripts/build-kanji-strokes.py` to regenerate the list. See
[`kanji-strokes.LICENSE.md`](../kanji-strokes.LICENSE.md) for the underlying
KANJIDIC2 data attribution.
