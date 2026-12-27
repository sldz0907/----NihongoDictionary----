"""Train Kotoba's printed-character classifier from rendered fonts."""

import argparse
import json
import os
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont
import torch
from torch import nn
from torch.nn import functional as F


ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "public"
SIDE = 32
TRAIN_FONTS = (
    "NotoSansJP-VF.ttf", "meiryo.ttc", "meiryob.ttc", "msgothic.ttc",
    "msmincho.ttc", "BIZ-UDGothicR.ttc", "BIZ-UDGothicB.ttc", "BIZ-UDMinchoM.ttc",
)
TEST_FONTS = ("YuGothM.ttc", "yumin.ttf")


def characters():
    kanji = (PUBLIC / "kanji-model/common_kanji.txt").read_text(encoding="utf-8").strip()
    kana = "".join(chr(code) for code in (*range(0x3041, 0x3097), *range(0x30A1, 0x30FB)))
    symbols = "々ー・。、！？「」『』（）［］、0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.,!?%:;+-/()¥￥"
    return ["", *dict.fromkeys(kanji + kana + symbols)]


def render_font(path, labels):
    font = ImageFont.truetype(str(path), 64)
    anchors = [font.getbbox(char, anchor="ls") for char in "語国漢田あほカア"]
    line_top = min(box[1] for box in anchors) - 1
    line_bottom = max(box[3] for box in anchors) + 1
    line_height = line_bottom - line_top

    def render(char):
        image = Image.new("L", (120, 120))
        ImageDraw.Draw(image).text((20, 82), char, fill=255, font=font, anchor="ls")
        return image

    missing = render("\U0010ffff").tobytes()
    pixels, ids = [], []
    for index, char in enumerate(labels[1:], 1):
        glyph = render(char)
        box = glyph.getbbox()
        if not box or glyph.tobytes() == missing:
            continue
        left, top, right, bottom = box
        scale = min(26 / line_height, 28 / (right - left))
        width = max(1, round((right - left) * scale))
        height = max(1, round((bottom - top) * scale))
        y = round(SIDE / 2 + (top - 82 - (line_top + line_bottom) / 2) * scale)
        normalized = Image.new("L", (SIDE, SIDE))
        normalized.paste(glyph.crop(box).resize((width, height), Image.Resampling.BILINEAR),
                         ((SIDE - width) // 2, y))
        pixels.append(np.asarray(normalized))
        ids.append(index)
    if not pixels:
        raise ValueError(f"No supported characters in {path}")
    return torch.tensor(np.stack(pixels))[:, None], torch.tensor(ids)


def samples(fonts, labels):
    tables = [render_font(font, labels) for font in fonts]
    return tuple(torch.cat(items) for items in zip(*tables))


class Classifier(nn.Module):
    def __init__(self, size):
        super().__init__()
        layers = []
        for source, target in [(1, 24), (24, 48), (48, 72)]:
            layers.extend((nn.Conv2d(source, target, 3, padding=1, bias=False),
                           nn.BatchNorm2d(target), nn.ReLU(), nn.MaxPool2d(2)))
        self.network = nn.Sequential(*layers, nn.Flatten(), nn.Linear(72 * 4 * 4, 192),
                                     nn.ReLU(), nn.Dropout(0.12), nn.Linear(192, size))

    def forward(self, image):
        return self.network(image)


def augment(images, targets):
    count = len(images)
    angles = torch.randn(count, 2, 3)
    angles[:, :, :2] *= 0.065
    angles[:, 0, 0] += 1
    angles[:, 1, 1] += 1
    angles[:, :, 2] *= 0.10
    grid = F.affine_grid(angles, images.shape, align_corners=False)
    images = F.grid_sample(images, grid, align_corners=False)
    blurred = F.avg_pool2d(images, 3, stride=1, padding=1)
    images = torch.lerp(images, blurred, torch.rand(count, 1, 1, 1) * 0.48)
    images = (images * (0.65 + torch.rand(count, 1, 1, 1) * 0.52)
              + torch.randn_like(images) * 0.027).clamp_(0, 1)

    # Teach the classifier to reject seams between two characters and isolated noise.
    negatives = count // 12
    if negatives:
        images[-negatives:] = torch.cat((images[:negatives, :, :, 16:],
                                         images[negatives:2 * negatives, :, :, :16]), dim=3)
        images[-max(1, negatives // 5):] *= torch.rand(max(1, negatives // 5), 1, 1, 1) * 0.16
        targets[-negatives:] = 0
    return images, targets


@torch.inference_mode()
def evaluate(model, images, labels):
    model.eval()
    total = 0
    for batch, targets in zip(images.split(192), labels.split(192)):
        total += (model(batch.float() / 255).argmax(1) == targets).sum().item()
    return total / len(labels)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--epochs", type=int, default=26)
    parser.add_argument("--threads", type=int, default=5)
    parser.add_argument("--fonts-dir", type=Path,
                        default=Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts")
    parser.add_argument("--train-font", type=Path, action="append")
    parser.add_argument("--test-font", type=Path, action="append")
    parser.add_argument("--output", type=Path, default=PUBLIC / "language")
    args = parser.parse_args()
    if args.epochs < 1 or args.threads < 1:
        parser.error("Use positive --epochs and --threads values.")
    train_fonts = args.train_font or [args.fonts_dir / font for font in TRAIN_FONTS]
    test_fonts = args.test_font or [args.fonts_dir / font for font in TEST_FONTS]
    if set(path.resolve() for path in train_fonts) & set(path.resolve() for path in test_fonts):
        parser.error("Use different fonts to train and evaluate.")
    torch.manual_seed(71)
    torch.set_num_threads(args.threads)
    torch.set_num_interop_threads(1)
    labels = characters()
    train_images, train_ids = samples(train_fonts, labels)
    test_images, test_ids = samples(test_fonts, labels)
    trained_ids = set(train_ids.tolist())
    if len(trained_ids) != len(labels) - 1:
        raise ValueError("Training fonts do not cover: " + "".join(
            label for i, label in enumerate(labels) if i and i not in trained_ids))
    print(f"{len(labels) - 1} labels, {len(train_ids)} training and {len(test_ids)} held-out glyphs", flush=True)

    model = Classifier(len(labels))
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.0025)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, args.epochs, eta_min=0.00035)
    args.output.mkdir(parents=True, exist_ok=True)
    best = 0.0
    for epoch in range(1, args.epochs + 1):
        model.train()
        for indices in torch.randperm(len(train_ids)).split(192):
            batch, targets = augment(train_images[indices].float() / 255, train_ids[indices])
            optimizer.zero_grad()
            loss = F.cross_entropy(model(batch), targets)
            loss.backward()
            optimizer.step()
        schedule.step()
        accuracy = evaluate(model, test_images, test_ids)
        print(f"Epoch {epoch:02d}: held-out font top-1 {accuracy:.2%}", flush=True)
        if accuracy > best:
            best = accuracy
            pending = args.output / "ocr.pending"
            torch.onnx.export(model, torch.zeros(1, 1, SIDE, SIDE), pending,
                              input_names=["image"], output_names=["logits"], opset_version=17,
                              dynamic_axes={"image": {0: "batch"}, "logits": {0: "batch"}})
            pending.replace(args.output / "ocr.onnx")
            (args.output / "ocr.json").write_text(json.dumps({
                "labels": labels, "side": SIDE, "epoch": epoch, "heldOutGlyphs": len(test_ids),
                "heldOutAccuracy": round(best, 5), "trainingGlyphs": len(train_ids),
                "trainingFonts": [font.name for font in train_fonts],
                "heldOutFonts": [font.name for font in test_fonts],
            }, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()
