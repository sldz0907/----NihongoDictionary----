"""Adapt the Kotoba character model for Japanese print and Vietnamese Latin text."""

import argparse
import json
import os
from pathlib import Path
import unicodedata

import numpy as np
import onnx
from onnx import numpy_helper
from PIL import Image, ImageDraw, ImageFont
import torch
from torch import nn
from torch.nn import functional as F

from train_ocr import SIDE, augment


ROOT = Path(__file__).resolve().parents[2]
TRAIN = (
    ("NotoSansJP-VF.ttf", 38), ("meiryo.ttc", 20), ("msgothic.ttc", 22),
    ("msmincho.ttc", 18), ("BIZ-UDGothicR.ttc", 26), ("yumin.ttf", 24),
    ("UDDigiKyokashoN-R.ttc", 16), ("UDDigiKyokashoN-R.ttc", 26),
    ("YuGothM.ttc", 18), ("YuGothM.ttc", 32),
    ("arial.ttf", 20), ("times.ttf", 22), ("segoeui.ttf", 18), ("calibri.ttf", 27),
)
TEST = (("UDDigiKyokashoN-B.ttc", 19), ("YuGothL.ttc", 22), ("yumindb.ttf", 24),
        ("verdana.ttf", 19), ("cambria.ttc", 24))
JP_ANCHORS = "語国漢田あほカア"
LATIN_ANCHORS = "ÁĐáêỡgyq"


def is_latin(char):
    return char and "LATIN" in unicodedata.name(char, "")


def labels_with_vietnamese(old):
    vowels = "aăâeêioôơuưyAĂÂEÊIOÔƠUƯY"
    accents = "\u0300\u0301\u0303\u0309\u0323"
    extra = [unicodedata.normalize("NFC", letter + mark)
             for letter in vowels for mark in ("", *accents)]
    return list(dict.fromkeys([*old, *extra, "đ", "Đ", "°", "〜"]))


def glyphs(path, size, labels):
    font = ImageFont.truetype(str(path), size)
    baseline = size * 2
    room = size * 3

    def render(char):
        image = Image.new("L", (room, room))
        ImageDraw.Draw(image).text((size // 2, baseline), char, fill=255, font=font, anchor="ls")
        return image

    tofu = render("\U0010ffff").tobytes()
    japanese = render("語").tobytes() not in (tofu, bytes(room * room))
    anchors = JP_ANCHORS if japanese else LATIN_ANCHORS
    boxes = [font.getbbox(char, anchor="ls") for char in anchors]
    top = min(box[1] for box in boxes) - 1
    bottom = max(box[3] for box in boxes) + 1
    lm = []
    for i, char in enumerate(labels[1:], 1):
        if not japanese and not (is_latin(char) or char.isascii() or char == "°"):
            continue
        image = render(char)
        box = image.getbbox()
        if not box or image.tobytes() == tofu:
            continue
        left, above, right, below = box
        scale = min(26 / (bottom - top), 28 / (right - left))
        width = max(1, round((right - left) * scale))
        height = max(1, round((below - above) * scale))
        target = Image.new("L", (SIDE, SIDE))
        y = round(SIDE / 2 + (above - baseline - (top + bottom) / 2) * scale)
        target.paste(image.crop(box).resize((width, height), Image.Resampling.BILINEAR),
                     ((SIDE - width) // 2, y))
        lm.append((np.asarray(target), i))
    return lm


def samples(settings, fonts, labels):
    rows = [item for name, size in settings for item in glyphs(fonts / name, size, labels)]
    images, ids = zip(*rows)
    return torch.from_numpy(np.stack(images))[:, None], torch.tensor(ids)


class PhotoClassifier(nn.Module):
    def __init__(self, size):
        super().__init__()
        self.encoder = nn.Sequential(
            nn.Conv2d(1, 24, 3, padding=1), nn.ReLU(), nn.MaxPool2d(2),
            nn.Conv2d(24, 48, 3, padding=1), nn.ReLU(), nn.MaxPool2d(2),
            nn.Conv2d(48, 72, 3, padding=1), nn.ReLU(), nn.MaxPool2d(2),
            nn.Flatten(), nn.Linear(72 * 4 * 4, 192), nn.ReLU(), nn.Dropout(0.10),
        )
        self.head = nn.Linear(192, size)

    def forward(self, image):
        return self.head(self.encoder(image))


@torch.no_grad()
def restore(model, path, old, labels):
    graph = onnx.load(path).graph
    arrays = {parameter.name: torch.from_numpy(numpy_helper.to_array(parameter).copy())
              for parameter in graph.initializer}
    layers = [layer for layer in model.encoder if isinstance(layer, (nn.Conv2d, nn.Linear))]
    affine = [node for node in graph.node if node.op_type in ("Conv", "Gemm")]
    if len(affine) != len(layers) + 1 or labels[:len(old)] != old:
        raise ValueError("Use a Kotoba OCR checkpoint with its matching label file.")
    for layer, origin in zip(layers, affine):
        layer.weight.copy_(arrays[origin.input[1]])
        layer.bias.copy_(arrays[origin.input[2]])
    weight, bias = (arrays[name] for name in affine[-1].input[1:])
    model.head.weight[:len(old)].copy_(weight)
    model.head.bias[:len(old)].copy_(bias)
    index = {char: id for id, char in enumerate(old)}
    for id, char in enumerate(labels[len(old):], len(old)):
        basis = unicodedata.normalize("NFD", char)[0]
        if char in "đĐ":
            basis = "D" if char.isupper() else "d"
        if basis in index:
            model.head.weight[id].copy_(weight[index[basis]])
            model.head.bias[id] = bias[index[basis]] - 1.5


@torch.inference_mode()
def evaluate(model, data, latin):
    model.eval()
    images, ids = data
    correct = torch.cat([model(batch.float() / 255).argmax(1) for batch in images.split(224)]) == ids
    is_latin = latin[ids]
    return {"japaneseAndSymbols": correct[~is_latin].float().mean().item(),
            "latin": correct[is_latin].float().mean().item()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", required=True, type=Path, help="Directory with the Kotoba ocr.onnx and ocr.json.")
    parser.add_argument("--output", type=Path, default=ROOT / "public/language")
    parser.add_argument("--fonts", type=Path, default=Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts")
    parser.add_argument("--epochs", type=int, default=10)
    parser.add_argument("--threads", type=int, default=5)
    args = parser.parse_args()
    if args.epochs < 1 or args.threads < 1:
        parser.error("Use positive epoch and thread counts.")
    torch.manual_seed(856)
    torch.set_num_threads(args.threads)
    torch.set_num_interop_threads(1)
    old = json.loads((args.base / "ocr.json").read_text(encoding="utf-8"))["labels"]
    labels = labels_with_vietnamese(old)
    latin = torch.tensor([bool(is_latin(char)) for char in labels])
    model = PhotoClassifier(len(labels))
    restore(model, args.base / "ocr.onnx", old, labels)
    images, targets = samples(TRAIN, args.fonts, labels)
    checks = samples(TEST, args.fonts, labels)
    print(f"{len(images)} train, {len(checks[0])} check, {len(labels) - 1} labels", flush=True)
    print(f"Before adaptation: {evaluate(model, checks, latin)}", flush=True)
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.00075)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, args.epochs, eta_min=0.00015)
    latin_indices = torch.nonzero(latin[targets]).flatten()
    args.output.mkdir(parents=True, exist_ok=True)
    best = 0
    for epoch in range(1, args.epochs + 1):
        model.train()
        order = torch.cat((torch.arange(len(targets)), latin_indices.repeat(2)))
        order = order[torch.randperm(len(order))]
        for indices in order.split(224):
            batch, expected = augment(images[indices].float() / 255, targets[indices])
            batch *= 0.52 + torch.rand(len(batch), 1, 1, 1) * 0.6
            optimizer.zero_grad()
            loss = F.cross_entropy(model(batch), expected, label_smoothing=0.012)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 4.0)
            optimizer.step()
        schedule.step()
        scores = evaluate(model, checks, latin)
        print(f"Epoch {epoch}: {scores}", flush=True)
        value = 0.72 * scores["japaneseAndSymbols"] + 0.28 * scores["latin"]
        if value > best:
            best = value
            pending = args.output / "ocr.pending"
            torch.onnx.export(model, torch.zeros(1, 1, SIDE, SIDE), pending,
                              input_names=["image"], output_names=["logits"], opset_version=17,
                              dynamic_axes={"image": {0: "batch"}, "logits": {0: "batch"}})
            pending.replace(args.output / "ocr.onnx")
            (args.output / "ocr.json").write_text(json.dumps({
                "labels": labels, "side": SIDE, "epoch": epoch, "classification": ["ja", "latin"],
                "trainingGlyphs": len(images), "heldOutGlyphs": len(checks[0]), "heldOutScores": scores,
                "trainingFontsAndSizes": TRAIN, "heldOutFontsAndSizes": TEST,
            }, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()
