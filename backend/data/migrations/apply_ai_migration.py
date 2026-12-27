"""Apply idempotent AI & search optimization migration to PostgreSQL and record EF history."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend" / "ai"))

from app.config import resolve_db_dsn

MIGRATION_ID = "20261226000100_AiAndSearchOptimization"

SQL = """
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

ALTER TABLE dictionary.entries
    ADD COLUMN IF NOT EXISTS jlpt_level smallint,
    ADD COLUMN IF NOT EXISTS frequency_rank integer;

CREATE INDEX IF NOT EXISTS entries_jlpt_freq_idx
    ON dictionary.entries(jlpt_level, frequency_rank)
    WHERE is_active;

CREATE INDEX IF NOT EXISTS entry_forms_lookup_trgm_idx
    ON dictionary.entry_forms USING gin (lookup_key gin_trgm_ops);

CREATE INDEX IF NOT EXISTS gloss_vi_lookup_trgm_idx
    ON dictionary.sense_glosses USING gin (lookup_key gin_trgm_ops)
    WHERE lang = 'vi' AND is_published AND octet_length(lookup_key) <= 2048;

CREATE TABLE IF NOT EXISTS dictionary.grammar_points (
    id serial PRIMARY KEY,
    slug text UNIQUE NOT NULL,
    level text NOT NULL,
    title text NOT NULL,
    meaning text NOT NULL,
    structure text NOT NULL,
    note text NOT NULL DEFAULT '',
    pattern text NOT NULL DEFAULT '',
    lemma_rule text NOT NULL DEFAULT '',
    examples jsonb NOT NULL DEFAULT '[]'::jsonb,
    sort_order integer NOT NULL DEFAULT 0,
    search_text text NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS grammar_points_level_sort_idx
    ON dictionary.grammar_points(level, sort_order);

CREATE INDEX IF NOT EXISTS grammar_points_search_trgm_idx
    ON dictionary.grammar_points USING gin (search_text gin_trgm_ops);
"""


def main() -> None:
    import psycopg

    dsn = resolve_db_dsn()
    if not dsn:
        raise RuntimeError("Database DSN not configured.")

    with psycopg.connect(dsn) as conn:
        with conn.cursor() as cur:
            cur.execute('SELECT "MigrationId", "ProductVersion" FROM public."__EFMigrationsHistory" ORDER BY 1')
            rows = cur.fetchall()
            print("Existing EF migrations:", rows)
            product_version = rows[-1][1] if rows else "10.0.0"

            cur.execute(SQL)
            cur.execute(
                'INSERT INTO public."__EFMigrationsHistory" ("MigrationId", "ProductVersion") VALUES (%s, %s) ON CONFLICT DO NOTHING',
                (MIGRATION_ID, product_version),
            )
            conn.commit()
            cur.execute("SELECT extname, extversion FROM pg_extension WHERE extname IN ('pg_trgm', 'unaccent') ORDER BY 1")
            print("Installed extensions:", cur.fetchall())
            print("Migration applied successfully.")


if __name__ == "__main__":
    main()
