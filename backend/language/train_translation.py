"""Train one Japanese–Vietnamese sequence-to-sequence model in both directions."""

import argparse
import bz2
from collections import Counter, defaultdict
import csv
import hashlib
import io
import json
from pathlib import Path
import random
import re
import unicodedata
import zipfile

import sentencepiece as spm
import torch
from torch import nn
from torch.nn import functional as F
from torch.nn.utils.rnn import pack_padded_sequence, pad_packed_sequence, pad_sequence

from context_pairs import CAUSES, contextual_pairs
from expanded_parallel import massive_pairs, sentence_records, talpco_pairs, tatoeba_pivot
from lesson_pairs import lesson_pairs, reference_lesson_pairs


ROOT = Path(__file__).resolve().parents[2]
PAD, UNK, BOS, EOS, JA_VI, VI_JA = range(6)
MAX_TOKENS = 64
SEED = 710
JAPANESE = re.compile(r"[\u3041-\u30ff\u3400-\u9fff]")


def normalize(text):
    return " ".join(unicodedata.normalize("NFKC", text).split())


def clean_pairs(pairs):
    return list(dict.fromkeys((j, v) for ja, vi in pairs
                              if (j := normalize(ja)) and (v := normalize(vi))
                              and len(j) <= 180 and len(v) <= 320 and JAPANESE.search(j)
                              and not JAPANESE.search(v) and len(re.findall(r"[^\W\d_]", v)) >= 2))


def ja_key(text):
    return re.sub(r"[\s。、,]", "", normalize(text))


def vi_key(text):
    return normalize(text).lower().rstrip(".")


def editor_pairs():
    path = ROOT / "backend/language/lesson-sentences.tsv"
    with path.open(encoding="utf-8-sig", newline="") as source:
        rows = list(csv.reader(source, delimiter="\t"))
    path = ROOT / "src/features/language/grammar.json"
    grammar = json.loads(path.read_text(encoding="utf-8"))
    return clean_pairs(rows + [example for item in grammar for example in item["examples"]])


def polite_pairs():
    data = json.loads(Path(__file__).with_name("polite-clauses.json").read_text(encoding="utf-8"))
    for stem, vietnamese in data["clauses"]:
        yield f"{stem}いただきます。", f"Xin phép {vietnamese}."
    for topic, meaning in data["topics"]:
        for stem, particles, verbs in data["verbs"]:
            for particle in particles:
                for verb in verbs:
                    yield f"{topic}{particle}{stem}いただきます。", f"Xin phép {verb} {meaning}."


def alt_pairs(source):
    prefix = "ALT-Parallel-Corpus-20191206"
    with zipfile.ZipFile(source / f"{prefix}.zip") as archive:
        def texts(language):
            rows = archive.read(f"{prefix}/data_{language}.txt").decode("utf-8-sig").splitlines()
            return dict(row.split("\t", 1) for row in rows if "\t" in row)
        japanese, vietnamese = texts("ja"), texts("vi")
    splits = {}
    for split in ("train", "dev", "test"):
        articles = (source / f"URL-{split}.txt").read_text(encoding="utf-8-sig").splitlines()
        ids = {row.split("\t", 1)[0].split(".")[-1] for row in articles if row}
        splits[split] = clean_pairs((japanese[key], vietnamese[key]) for key in japanese
                                    if key in vietnamese and key.split(".")[1] in ids)
    return splits


def tatoeba_pairs(source):
    japanese = sentence_records(source, "jpn")
    vietnamese = sentence_records(source, "vie")
    pairs = []
    credits = {}
    with bz2.open(source / "jpn-vie_links.tsv.bz2", "rt", encoding="utf-8") as file:
        for row in file:
            ja_id, vi_id = row.split()
            if ja_id not in japanese or vi_id not in vietnamese:
                continue
            ja, ja_author = japanese[ja_id]
            vi, vi_author = vietnamese[vi_id]
            pairs.append((ja, vi))
            credits[ja_id] = ja_author
            credits[vi_id] = vi_author
    return clean_pairs(pairs), credits


def unique_from(pairs, reserved):
    ja_reserved = {ja_key(ja) for ja, _ in reserved}
    vi_reserved = {vi_key(vi) for _, vi in reserved}
    return [(ja, vi) for ja, vi in pairs if ja_key(ja) not in ja_reserved and vi_key(vi) not in vi_reserved]


def load_data(args):
    rng = random.Random(SEED)
    edited = editor_pairs()
    alt = alt_pairs(args.source)
    tatoeba, credits = tatoeba_pairs(args.source)
    synthetic = clean_pairs(lesson_pairs())
    rng.shuffle(synthetic)
    rng.shuffle(tatoeba)
    alt_dev, alt_test = unique_from(alt["dev"], edited), unique_from(alt["test"], edited + alt["dev"])
    exercise = unique_from(synthetic, edited + alt_dev + alt_test)
    exercise_dev = exercise[:400]
    exercise_test = unique_from(exercise[400:1100], exercise_dev)[:450]
    conversation = unique_from(tatoeba, edited + alt_dev + alt_test + exercise_dev + exercise_test)
    conversation_dev = conversation[:260]
    conversation_test = unique_from(conversation[260:700], conversation_dev)[:300]
    dev = {"alt": alt_dev, "tatoeba": conversation_dev, "lesson": exercise_dev}
    test = {"alt": alt_test, "tatoeba": conversation_test, "lesson": exercise_test}
    held_out = [pair for groups in (dev, test) for group in groups.values() for pair in group]
    extra = []
    for path in args.extra:
        with path.open(encoding="utf-8-sig", newline="") as source:
            extra.extend(tuple(row) for row in csv.reader(source, delimiter="\t") if len(row) == 2)
    groups = {"edited": edited, "alt": alt["train"], "tatoeba": conversation[260:],
              "lesson": exercise[400:400 + args.lesson_limit], "extra": clean_pairs(extra)}
    groups["polite"] = clean_pairs(polite_pairs())
    if args.contextual:
        existing = [pair for pairs in groups.values() for pair in pairs]
        added = unique_from(clean_pairs(contextual_pairs()), held_out + existing)
        rng.shuffle(added)
        dev["context"] = added[:200]
        test["context"] = unique_from(added[200:550], dev["context"])[:240]
        reserved = dev["context"] + test["context"]
        held_out.extend(reserved)
        groups["context"] = added[200:]
        if args.replay_limit:
            originals = ("alt", "tatoeba", "lesson")
            portion = min(1, args.replay_limit / sum(len(groups[name]) for name in originals))
            for name in originals:
                pairs = groups[name]
                groups[name] = rng.sample(pairs, round(len(pairs) * portion))
    if args.expanded:
        massive = massive_pairs(args.source)
        talpco = unique_from(clean_pairs(talpco_pairs(args.source)), held_out + edited)
        rng.shuffle(talpco)
        dev["talpco"] = talpco[:140]
        test["talpco"] = unique_from(talpco[140:370], dev["talpco"])[:160]
        held_out.extend(dev["talpco"] + test["talpco"])
        dev["massive"] = unique_from(clean_pairs(massive["dev"]), held_out + edited)[:500]
        test["massive"] = unique_from(clean_pairs(massive["test"]), held_out + edited + dev["massive"])[:600]
        held_out.extend(dev["massive"] + test["massive"])
        groups["talpco"] = talpco[140:]
        groups["massive"] = clean_pairs(massive["train"])
        pivot, pivot_credits = tatoeba_pivot(args.source)
        existing = [pair for pairs in groups.values() for pair in pairs]
        pivot = unique_from(clean_pairs(pivot), held_out + existing)
        rng.shuffle(pivot)
        groups["tatoebaPivot"] = pivot[:9000]
        credits.update(pivot_credits)
    groups = {name: unique_from(pairs, held_out) for name, pairs in groups.items()}
    train = list(dict.fromkeys(pair for group in groups.values() for pair in group))
    return train, dev, test, edited, credits, {name: len(group) for name, group in groups.items()}


def tokenizer_for(train, vocab_size, work):
    model = io.BytesIO()
    spm.SentencePieceTrainer.train(
        sentence_iterator=(sentence for pair in train for sentence in pair),
        model_writer=model, model_type="bpe",
        vocab_size=vocab_size, hard_vocab_limit=False, character_coverage=0.9995,
        normalization_rule_name="identity", shuffle_input_sentence=False, num_threads=4,
        minloglevel=2, pad_id=PAD, unk_id=UNK, bos_id=BOS, eos_id=EOS,
        user_defined_symbols=["<ja-vi>", "<vi-ja>"],
    )
    model_bytes = model.getvalue()
    (work / "tokenizer.model").write_bytes(model_bytes)
    return spm.SentencePieceProcessor(model_proto=model_bytes)


def encode(pairs, tokenizer):
    japanese = tokenizer.encode([ja for ja, _ in pairs])
    vietnamese = tokenizer.encode([vi for _, vi in pairs])
    examples = []
    for (ja, vi), j_ids, v_ids in zip(pairs, japanese, vietnamese):
        if max(len(j_ids), len(v_ids)) + 2 <= MAX_TOKENS:
            examples.extend((([JA_VI, *j_ids, EOS], [BOS, *v_ids, EOS], vi),
                             ([VI_JA, *v_ids, EOS], [BOS, *j_ids, EOS], ja)))
    return examples


def batches(examples, size, rng):
    buckets = defaultdict(list)
    for sample in examples:
        buckets[max(len(sample[0]), len(sample[1])) // 6].append(sample)
    result = []
    for values in buckets.values():
        rng.shuffle(values)
        result.extend(values[i:i + size] for i in range(0, len(values), size))
    rng.shuffle(result)
    return result


class Translator(nn.Module):
    def __init__(self, vocab, hidden=128, embedding=96):
        super().__init__()
        self.embedding = nn.Embedding(vocab, embedding, padding_idx=PAD)
        self.dropout = nn.Dropout(0.12)
        self.encoder = nn.GRU(embedding, hidden // 2, batch_first=True, bidirectional=True)
        self.initial = nn.Linear(hidden, hidden)
        self.decoder = nn.GRU(embedding, hidden, batch_first=True)
        self.query = nn.Linear(hidden, hidden, bias=False)
        self.fusion = nn.Linear(hidden * 2, embedding)
        self.vocab_bias = nn.Parameter(torch.zeros(vocab))
        self.scale = hidden ** -0.5

    def encode(self, source, lengths=None):
        embedded = self.dropout(self.embedding(source))
        if lengths is None:
            memory, state = self.encoder(embedded)
        else:
            packed = pack_padded_sequence(embedded, lengths, batch_first=True, enforce_sorted=False)
            packed, state = self.encoder(packed)
            memory, _ = pad_packed_sequence(packed, batch_first=True, total_length=source.shape[1])
        state = torch.tanh(self.initial(torch.cat((state[0], state[1]), dim=-1))).unsqueeze(0)
        return memory, state

    def decode(self, tokens, memory, state, padding=None):
        output, state = self.decoder(self.dropout(self.embedding(tokens)), state)
        scores = self.query(output) @ memory.transpose(1, 2) * self.scale
        if padding is not None:
            scores = scores.masked_fill(padding[:, None, :], -1e4)
        context = scores.softmax(-1) @ memory
        hidden = torch.tanh(self.fusion(torch.cat((output, context), dim=-1)))
        return F.linear(self.dropout(hidden), self.embedding.weight, self.vocab_bias), state

    def forward(self, source, lengths, target):
        memory, state = self.encode(source, lengths)
        return self.decode(target, memory, state, source == PAD)[0]


class Encoder(nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, source):
        return self.model.encode(source)


class Decoder(nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, token, memory, state):
        logits, next_state = self.model.decode(token, memory, state)
        return logits[:, 0, :], next_state


def tensors(samples, device):
    source, target, _ = zip(*samples)
    lengths = torch.tensor([len(row) for row in source])
    padded = [pad_sequence([torch.tensor(row) for row in data], batch_first=True).to(device)
              for data in (source, target)]
    return padded[0], lengths, padded[1]


def losses(model, samples, device):
    source, lengths, target = tensors(samples, device)
    logits = model(source, lengths, target[:, :-1])
    expected = target[:, 1:].reshape(-1)
    loss = F.cross_entropy(logits.flatten(0, 1), expected, ignore_index=PAD,
                           reduction="sum", label_smoothing=0.03 if model.training else 0.0)
    return loss, (expected != PAD).sum()


@torch.inference_mode()
def validation_loss(model, examples, device):
    model.eval()
    summed = tokens = 0
    for batch in batches(examples, 64, random.Random(SEED)):
        loss, count = losses(model, batch, device)
        summed += loss.item()
        tokens += count.item()
    return summed / tokens


@torch.inference_mode()
def predict(model, examples, tokenizer):
    source, lengths, _ = tensors(examples, "cpu")
    memory, state = model.encode(source, lengths)
    tokens = torch.full((len(examples), 1), BOS)
    output = [[] for _ in examples]
    finished = set()
    for _ in range(MAX_TOKENS):
        logits, state = model.decode(tokens, memory, state, source == PAD)
        logits[:, :, [PAD, UNK, BOS, JA_VI, VI_JA]] = -torch.inf
        tokens = logits.argmax(-1)
        for index, token in enumerate(tokens.squeeze(1).tolist()):
            if token == EOS:
                finished.add(index)
            if index not in finished:
                output[index].append(token)
        if len(finished) == len(output):
            break
    return tokenizer.decode(output)


def chrf(prediction, reference):
    left, right = "".join(prediction.split()), "".join(reference.split())
    precision, recall, orders = 0, 0, 0
    for size in range(1, 7):
        a, b = (Counter(text[i:i + size] for i in range(len(text) - size + 1)) for text in (left, right))
        if a and b:
            common = sum((a & b).values())
            precision += common / sum(a.values())
            recall += common / sum(b.values())
            orders += 1
    return 5 * precision * recall / (orders * (4 * precision + recall)) if precision and recall else 0


def benchmark(model, tokenizer, test):
    results = {}
    for name, pairs in test.items():
        examples = encode(pairs, tokenizer)
        results[name] = {}
        for language, direction in (("jaVi", JA_VI), ("viJa", VI_JA)):
            items = [row for row in examples if row[0][0] == direction]
            if not items:
                continue
            scores, matches = [], 0
            for i in range(0, len(items), 48):
                batch = items[i:i + 48]
                for text, (_, _, expected) in zip(predict(model, batch, tokenizer), batch):
                    scores.append(chrf(text, expected))
                    matches += normalize(text) == normalize(expected)
            results[name][language] = {"sentences": len(items), "exact": round(matches / len(items), 4),
                                       "meanSentenceChrF": round(sum(scores) / len(scores) * 100, 2)}
    return results


def write_json(path, value):
    pending = path.with_suffix(".pending")
    pending.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    pending.replace(path)


def write_ocr_context(pairs, output):
    bigrams, trigrams = Counter(), Counter()
    for ja, vi in pairs:
        lines = ("^^" + "".join(ja.split()).replace("?", "？").replace("!", "！"),
                 *("^^" + word for word in vi.split()))
        for line in lines:
            bigrams.update(a + b for a, b in zip(line, line[1:]))
            trigrams.update(a + b + c for a, b, c in zip(line, line[1:], line[2:]))
    write_json(output / "ocr-context.json", {
        "bigrams": {key: count for key, count in bigrams.items() if count >= 3},
        "trigrams": {key: count for key, count in trigrams.items() if count >= 4},
    })


def write_reference_sentences(sentences, output):
    write_json(output / "sentences.json", {
        "sentences": clean_pairs([*sentences, *reference_lesson_pairs()]),
        "causes": [cause for cause, _ in CAUSES],
        "effects": list(dict.fromkeys(effect for _, effects in CAUSES for effect in effects)),
        "polite": clean_pairs(polite_pairs()),
    })


def export(model, tokenizer, output):
    model.eval().cpu()
    source = torch.tensor([[JA_VI, 6, EOS]], dtype=torch.int64)
    memory, state = model.encode(source)
    torch.onnx.export(Encoder(model).eval(), (source,), output / "encoder.pending",
                      input_names=["source"], output_names=["memory", "state"], opset_version=17,
                      dynamic_axes={"source": {1: "tokens"}, "memory": {1: "tokens"}})
    torch.onnx.export(Decoder(model).eval(), (torch.tensor([[BOS]]), memory.detach(), state.detach()),
                      output / "decoder.pending", input_names=["token", "memory", "state"],
                      output_names=["logits", "next_state"], opset_version=17,
                      dynamic_axes={"memory": {1: "tokens"}})
    for name in ("encoder", "decoder"):
        (output / f"{name}.pending").replace(output / f"{name}.onnx")
    write_json(output / "tokenizer.json", {
        "tokens": [tokenizer.id_to_piece(i) for i in range(tokenizer.vocab_size())],
        "maxTokens": MAX_TOKENS,
    })


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=ROOT / ".kotoba-dev/language")
    parser.add_argument("--work", type=Path, default=ROOT / ".kotoba-dev/language/translation")
    parser.add_argument("--output", type=Path, default=ROOT / "public/language")
    parser.add_argument("--extra", type=Path, action="append", default=[])
    parser.add_argument("--contextual", action="store_true", help="Include additional modifiers and multi-clause examples.")
    parser.add_argument("--expanded", action="store_true", help="Add MASSIVE, TALPCo and Tatoeba pivot data.")
    parser.add_argument("--replay-limit", type=int, default=0, help="Limit baseline examples during contextual adaptation.")
    parser.add_argument("--resume-from", type=Path, help="Directory containing translation.pt and tokenizer.model from a prior Kotoba run.")
    parser.add_argument("--epochs", type=int, default=14)
    parser.add_argument("--schedule-epochs", type=int, help="Cosine schedule length when taking an earlier checkpoint.")
    parser.add_argument("--threads", type=int, default=6)
    parser.add_argument("--batch", type=int, default=96)
    parser.add_argument("--vocab", type=int, default=5800)
    parser.add_argument("--lesson-limit", type=int, default=13000)
    args = parser.parse_args()
    if min(args.epochs, args.threads, args.batch, args.vocab, args.lesson_limit) < 1 or args.replay_limit < 0:
        parser.error("Invalid training size, epoch, or thread count.")
    if args.schedule_epochs is not None and args.schedule_epochs < args.epochs:
        parser.error("--schedule-epochs must be at least --epochs.")
    args.work.mkdir(parents=True, exist_ok=True)
    args.output.mkdir(parents=True, exist_ok=True)
    torch.manual_seed(SEED)
    torch.set_num_threads(args.threads)
    torch.set_num_interop_threads(1)
    device = "cuda" if torch.cuda.is_available() else "cpu"

    train, dev, test, memory, credits, groups = load_data(args)
    if args.resume_from:
        tokenizer_bytes = (args.resume_from / "tokenizer.model").read_bytes()
        tokenizer = spm.SentencePieceProcessor(model_proto=tokenizer_bytes)
        (args.work / "tokenizer.model").write_bytes(tokenizer_bytes)
    else:
        tokenizer = tokenizer_for(train, args.vocab, args.work)
    examples = encode(train, tokenizer)
    checks = encode([pair for pairs in dev.values() for pair in pairs], tokenizer)
    print(f"Training on {len(examples) // 2} distinct parallel pairs ({groups}), device {device}", flush=True)
    write_reference_sentences(memory, args.output)
    write_ocr_context(train, args.output)
    with (args.output / "tatoeba-attribution.tsv").open("w", encoding="utf-8", newline="") as file:
        writer = csv.writer(file, delimiter="\t", lineterminator="\n")
        writer.writerow(["sentence", "author", "license"])
        writer.writerows((f"https://tatoeba.org/en/sentences/show/{key}", author, "CC BY 2.0 FR")
                         for key, author in sorted(credits.items(), key=lambda row: int(row[0])))

    model = Translator(tokenizer.vocab_size()).to(device)
    if args.resume_from:
        state = torch.load(args.resume_from / "translation.pt", map_location=device, weights_only=True)
        model.load_state_dict(state)
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.0014 if args.resume_from else 0.003)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, args.schedule_epochs or args.epochs, eta_min=0.0004)
    rng = random.Random(SEED)
    best_loss = float("inf")
    best_epoch = 0
    checkpoint = args.work / "translation.pt"
    for epoch in range(1, args.epochs + 1):
        model.train()
        for batch in batches(examples, args.batch, rng):
            optimizer.zero_grad()
            loss, count = losses(model, batch, device)
            (loss / count).backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
        schedule.step()
        value = validation_loss(model, checks, device)
        print(f"Epoch {epoch:02d}: validation token cross-entropy {value:.4f}", flush=True)
        if value < best_loss:
            best_loss, best_epoch = value, epoch
            pending_checkpoint = checkpoint.with_suffix(".pending")
            torch.save(model.state_dict(), pending_checkpoint)
            pending_checkpoint.replace(checkpoint)
            copy = Translator(tokenizer.vocab_size())
            copy.load_state_dict(torch.load(checkpoint, map_location="cpu", weights_only=True))
            export(copy, tokenizer, args.output)

    model = model.cpu()
    model.load_state_dict(torch.load(checkpoint, map_location="cpu", weights_only=True))
    model.eval()
    sources = [path for path in args.source.iterdir() if path.is_file() and (
        path.suffix in (".zip", ".bz2") or path.name.startswith(("URL-", "talpco-", "amazon-massive-")))]
    evaluation = {
        "seed": SEED, "parallelTrainingPairs": len(examples) // 2, "beforeTokenLengthFilter": groups,
        "bestEpoch": best_epoch, "validationLoss": round(best_loss, 4),
        "continuedTraining": bool(args.resume_from),
        "test": benchmark(model, tokenizer, test),
        "sourceChecksums": {path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in sorted(sources)},
    }
    write_json(args.output / "translation-evaluation.json", evaluation)
    print(json.dumps(evaluation, indent=2), flush=True)


if __name__ == "__main__":
    main()
