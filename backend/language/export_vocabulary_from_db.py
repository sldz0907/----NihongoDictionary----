"""Export offline vocabulary.json directly from live PostgreSQL dictionary entries.

Replaces the legacy 6,500-item file (which had only 42 Vietnamese glosses and 6,458
English fallbacks) with all published Vietnamese entries from PostgreSQL.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend" / "ai"))

from app.config import resolve_db_dsn

OUT_PATH = ROOT / "public" / "language" / "vocabulary.json"


def main() -> None:
    import psycopg

    dsn = resolve_db_dsn()
    if not dsn:
        raise RuntimeError("Database DSN not configured.")

    sql = """
    SELECT
        COALESCE(
            (SELECT wf.text FROM dictionary.entry_forms wf
             WHERE wf.entry_id = e.id AND wf.kind = 'written'
             ORDER BY wf.display_order, wf.id LIMIT 1),
            (SELECT rf.text FROM dictionary.entry_forms rf
             WHERE rf.entry_id = e.id AND rf.kind = 'reading'
             ORDER BY rf.display_order, rf.id LIMIT 1)
        ) AS word,
        (SELECT rf.text FROM dictionary.entry_forms rf
         WHERE rf.entry_id = e.id AND rf.kind = 'reading'
         ORDER BY rf.display_order, rf.id LIMIT 1) AS reading,
        (SELECT string_agg(g.text, '; ' ORDER BY s.display_order, g.display_order, g.id)
         FROM dictionary.entry_senses s
         JOIN dictionary.sense_glosses g ON g.sense_id = s.id
         WHERE s.entry_id = e.id AND s.is_active AND g.lang = 'vi' AND g.is_published
        ) AS meaning_vi,
        (SELECT string_agg(g.text, '; ' ORDER BY s.display_order, g.display_order, g.id)
         FROM dictionary.entry_senses s
         JOIN dictionary.sense_glosses g ON g.sense_id = s.id
         WHERE s.entry_id = e.id AND s.is_active AND g.lang = 'en'
        ) AS meaning_en
    FROM dictionary.entries e
    WHERE e.is_active
      AND EXISTS (SELECT 1 FROM dictionary.published_senses ps WHERE ps.entry_id = e.id)
    ORDER BY e.external_key, e.id
    """

    items = []
    vi_count = 0
    en_count = 0
    with psycopg.connect(dsn) as conn:
        with conn.cursor() as cur:
            cur.execute(sql)
            for word, reading, meaning_vi, meaning_en in cur.fetchall():
                if not word:
                    continue
                if meaning_vi:
                    meaning = meaning_vi
                    lang = "vi"
                    vi_count += 1
                elif meaning_en:
                    meaning = meaning_en
                    lang = "en"
                    en_count += 1
                else:
                    continue
                if len(meaning) > 180:
                    meaning = meaning[:177].rstrip(" ;,") + "…"
                items.append(
                    {
                        "word": word,
                        "reading": reading or "",
                        "meaning": meaning,
                        "lang": lang,
                    }
                )

    OUT_PATH.write_text(json.dumps(items, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Exported {len(items)} vocabulary entries to {OUT_PATH} (vi={vi_count}, en={en_count})")


if __name__ == "__main__":
    main()
