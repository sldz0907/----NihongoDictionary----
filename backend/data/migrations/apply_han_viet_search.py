"""Apply Han-Viet compound search migration and populate entries.han_viet_display / han_viet_lookup.

Reads `dictionary.kanji.han_viet` (delimiter: ' · '), computes compound Han-Viet readings
for every active entry with a written kanji form (handling `々` repetition mark),
and stores folded unaccented lookup variants separated by `'|'` (capped at 8 variants per entry).
"""

from __future__ import annotations

import itertools
import re
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend" / "ai"))

from app.config import resolve_db_dsn

MIGRATION_ID = "20261226000200_HanVietSearch"
_HAN_RE = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]")
_SPACE_RE = re.compile(r"\s+")

SQL = """
ALTER TABLE dictionary.entries
    ADD COLUMN IF NOT EXISTS han_viet_display text,
    ADD COLUMN IF NOT EXISTS han_viet_lookup text;

CREATE INDEX IF NOT EXISTS entries_han_viet_lookup_idx
    ON dictionary.entries(han_viet_lookup text_pattern_ops)
    WHERE han_viet_lookup IS NOT NULL;

CREATE INDEX IF NOT EXISTS entries_han_viet_trgm_idx
    ON dictionary.entries USING gin (han_viet_lookup gin_trgm_ops)
    WHERE han_viet_lookup IS NOT NULL;
"""


def fold_vi(value: str) -> str:
    nfd = unicodedata.normalize("NFD", value)
    stripped = "".join(c for c in nfd if unicodedata.category(c) != "Mn")
    return _SPACE_RE.sub(" ", stripped.lower().replace("đ", "d").strip())


def compute_han_viet(written_text: str, kanji_map: dict[str, list[str]]) -> tuple[str | None, list[str]]:
    """Compute primary display reading and folded variant list for a written form."""
    chars: list[str] = []
    prev_han: str | None = None
    for ch in written_text:
        if ch == "々" and prev_han is not None:
            chars.append(prev_han)
        elif _HAN_RE.match(ch):
            chars.append(ch)
            prev_han = ch
        else:
            prev_han = None
    if not chars:
        return None, []

    per_char: list[list[str]] = []
    for ch in chars:
        readings = kanji_map.get(ch)
        if not readings:
            return None, []
        per_char.append(readings[:3])  # Keep up to 3 readings per kanji

    # Primary display uses first reading of each kanji (matches DatabaseEntryPage.jsx)
    display = " ".join(r[0].strip() for r in per_char).strip()
    if not display:
        return None, []

    # Generate up to 8 distinct folded combinations
    variants: list[str] = []
    seen: set[str] = set()
    for combo in itertools.product(*per_char):
        folded = fold_vi(" ".join(combo))
        if folded and folded not in seen:
            seen.add(folded)
            variants.append(folded)
            if len(variants) >= 8:
                break
    return display, variants


def main() -> None:
    import psycopg

    dsn = resolve_db_dsn()
    if not dsn:
        raise RuntimeError("Database DSN not configured.")

    with psycopg.connect(dsn) as conn:
        with conn.cursor() as cur:
            cur.execute('SELECT "ProductVersion" FROM public."__EFMigrationsHistory" ORDER BY 1 DESC LIMIT 1')
            row = cur.fetchone()
            product_version = row[0] if row else "10.0.4"

            cur.execute(SQL)
            cur.execute(
                'INSERT INTO public."__EFMigrationsHistory" ("MigrationId", "ProductVersion") VALUES (%s, %s) ON CONFLICT DO NOTHING',
                (MIGRATION_ID, product_version),
            )
            conn.commit()

            cur.execute("SELECT character, han_viet FROM dictionary.kanji WHERE han_viet IS NOT NULL AND btrim(han_viet) <> ''")
            kanji_map: dict[str, list[str]] = {}
            for ch, hv in cur.fetchall():
                parts = [p.strip() for p in hv.split("·") if p.strip()]
                if parts:
                    kanji_map[ch] = parts

            cur.execute(
                """
                SELECT e.id, f.text
                FROM dictionary.entries e
                JOIN dictionary.entry_forms f ON f.entry_id = e.id AND f.kind = 'written'
                WHERE e.is_active
                ORDER BY e.id, f.display_order, f.id
                """
            )
            by_entry: dict[str, list[str]] = {}
            for entry_id, text in cur.fetchall():
                by_entry.setdefault(str(entry_id), []).append(text)

            updates: list[tuple[str, str, str]] = []
            for entry_id, forms in by_entry.items():
                primary_display: str | None = None
                all_variants: list[str] = []
                seen_v: set[str] = set()
                for form_text in forms:
                    disp, variants = compute_han_viet(form_text, kanji_map)
                    if disp and primary_display is None:
                        primary_display = disp
                    for v in variants:
                        if v not in seen_v:
                            seen_v.add(v)
                            all_variants.append(v)
                            if len(all_variants) >= 8:
                                break
                if primary_display and all_variants:
                    updates.append((primary_display, "|".join(all_variants), entry_id))

            cur.executemany(
                "UPDATE dictionary.entries SET han_viet_display = %s, han_viet_lookup = %s WHERE id = %s::uuid",
                updates,
            )
            conn.commit()

            cur.execute(
                """
                SELECT f.text, e.han_viet_display, e.han_viet_lookup
                FROM dictionary.entries e
                JOIN dictionary.entry_forms f ON f.entry_id = e.id AND f.kind = 'written'
                WHERE f.text = ANY(%s)
                ORDER BY f.text
                """,
                (["清潔", "散歩", "天気", "人々"],),
            )
            print(f"Populated {len(updates)} active entries with Han-Viet search index.")
            print("Samples:", cur.fetchall())


if __name__ == "__main__":
    main()
