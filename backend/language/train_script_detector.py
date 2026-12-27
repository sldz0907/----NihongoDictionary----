"""Train a classifier for Japanese, Latin and neutral print regions."""

import argparse
import csv
import json
import os
from pathlib import Path
import random
import re

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
import torch
from torch import nn
from torch.nn import functional as F

from expanded_parallel import massive_pairs, talpco_pairs


ROOT = Path(__file__).resolve().parents[2]
WIDTH, HEIGHT = 112, 28
JP = re.compile(r"[\u3041-\u3096\u30a1-\u30fa\u3400-\u9fff々ー]")
LATIN = re.compile(r"[a-zA-Z\u00c0-\u01ff\u1ea0-\u1eff]")
TRAIN = (
    ("meiryo.ttc", "msmincho.ttc", "BIZ-UDGothicR.ttc", "UDDigiKyokashoN-R.ttc", "YuGothM.ttc"),
    ("arial.ttf", "times.ttf", "segoeui.ttf", "calibri.ttf", "consola.ttf"),
)
TEST = (("UDDigiKyokashoN-B.ttc", "yumin.ttf", "YuGothL.ttc"), ("verdana.ttf", "cambria.ttc", "segoeuil.ttf"))
NEUTRAL = ("123", "100.50", "123 456", "...", "2026", "3.1415", "(  )", "2025-12-25", "1234 - 5678", "!?#", "")


def text_sources(source):
    pairs = list(talpco_pairs(source))
    massive = massive_pairs(source)
    with (ROOT / "backend/language/lesson-sentences.tsv").open(encoding="utf-8", newline="") as file:
        pairs += list(csv.reader(file, delimiter="\t"))
    return pairs + massive["train"], massive["test"]


def make_window(text, font, rng):
    image = Image.new("L", (WIDTH, HEIGHT))
    if not text:
        return np.asarray(image)
    left, top, right, bottom = font.getbbox(text)
    if right <= left or bottom <= top:
        return np.asarray(image)
    letter = Image.new("L", (right - left + 4, bottom - top + 4))
    ImageDraw.Draw(letter).text((2 - left, 2 - top), text, fill=255, font=font)
    if rng.random() < 0.26:
        letter = letter.filter(ImageFilter.GaussianBlur(rng.uniform(0.25, 0.9)))
    scale = rng.uniform(20, 25) / max(1, letter.height - 3)
    letter = letter.resize((max(1, round(letter.width * scale)), max(1, round(letter.height * scale))), Image.Resampling.BILINEAR)
    horizontal = rng.randint(min(0, WIDTH - letter.width), max(0, WIDTH - letter.width))
    image.paste(letter, (horizontal, round((HEIGHT - letter.height) / 2) + rng.randint(-2, 2)))
    return np.asarray(image)


def examples(pairs, fonts_dir, families, size, seed):
    rng = random.Random(seed)
    fonts = [[ImageFont.truetype(str(fonts_dir / name), point)
              for name in family for point in (15, 21, 32, 47)] for family in families]
    languages = [[text for text in (pair[index] for pair in pairs)
                  if regex.search(text) and not opposite.search(text)]
                 for index, (regex, opposite) in enumerate(((JP, LATIN), (LATIN, JP)))]
    images, ids = [], []
    for i in range(size):
        label = i % 10
        label = 0 if label < 4 else 1 if label < 8 else 2
        if label == 2:
            font = rng.choice(fonts[rng.randrange(2)])
            text = rng.choice(NEUTRAL)
        else:
            font = rng.choice(fonts[label])
            text = rng.choice(languages[label])
            count = rng.randint(2, 13 if label == 0 else 27)
            start = rng.randint(0, max(0, len(text) - count))
            text = text[start:start + count].strip() or text
            if label == 0 and rng.random() < 0.25:
                text = "  ".join(text[j:j + 3] for j in range(0, len(text), 3))
        images.append(make_window(text, font, rng))
        ids.append(label)
    return torch.from_numpy(np.stack(images))[:, None], torch.tensor(ids)


def model():
    return nn.Sequential(
        nn.Conv2d(1, 12, 3, padding=1), nn.BatchNorm2d(12), nn.ReLU(), nn.MaxPool2d(2),
        nn.Conv2d(12, 24, 3, padding=1), nn.BatchNorm2d(24), nn.ReLU(), nn.MaxPool2d(2),
        nn.Conv2d(24, 32, 3, padding=1), nn.BatchNorm2d(32), nn.ReLU(),
        nn.AdaptiveAvgPool2d((1, 1)), nn.Flatten(), nn.Linear(32, 3),
    )


@torch.inference_mode()
def accuracy(network, check):
    network.eval()
    x, y = check
    predicted = torch.cat([network(batch.float() / 255).argmax(1) for batch in x.split(192)])
    return [(predicted[y == label] == label).float().mean().item() for label in range(3)]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=ROOT / "public/language")
    parser.add_argument("--fonts", type=Path, default=Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts")
    parser.add_argument("--epochs", type=int, default=10)
    parser.add_argument("--threads", type=int, default=4)
    args = parser.parse_args()
    torch.manual_seed(291)
    torch.set_num_threads(args.threads)
    torch.set_num_interop_threads(1)
    train, test = text_sources(args.source)
    images, targets = examples(train, args.fonts, TRAIN, 14000, 291)
    check = examples(test, args.fonts, TEST, 2000, 521)
    network = model()
    optimizer = torch.optim.AdamW(network.parameters(), lr=0.003)
    args.output.mkdir(parents=True, exist_ok=True)
    best = 0
    for epoch in range(1, args.epochs + 1):
        network.train()
        for indices in torch.randperm(len(targets)).split(192):
            batch = images[indices].float() / 255
            batch = (batch * (0.57 + 0.55 * torch.rand(len(batch), 1, 1, 1)) + 0.023 * torch.randn_like(batch)).clamp_(0, 1)
            optimizer.zero_grad()
            F.cross_entropy(network(batch), targets[indices], label_smoothing=0.02).backward()
            optimizer.step()
        scores = accuracy(network, check)
        print(f"Epoch {epoch} (Japanese, Latin, neutral): {scores}", flush=True)
        value = 0.42 * scores[0] + 0.42 * scores[1] + 0.16 * scores[2]
        if value > best:
            best = value
            pending = args.output / "script-detector.pending"
            torch.onnx.export(network, torch.zeros(1, 1, HEIGHT, WIDTH), pending,
                              input_names=["image"], output_names=["logits"], opset_version=17,
                              dynamic_axes={"image": {0: "batch"}, "logits": {0: "batch"}})
            pending.replace(args.output / "script-detector.onnx")
            (args.output / "script-detector.json").write_text(json.dumps({
                "labels": ["ja", "latin", "neutral"], "width": WIDTH, "height": HEIGHT,
                "trainingWindows": len(images), "heldOutWindows": len(check[0]),
                "epoch": epoch, "heldOutAccuracy": scores,
            }), encoding="utf-8")


if __name__ == "__main__":
    main()
