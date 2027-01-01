from __future__ import annotations

import logging
import re
import socket
import threading
import time
from typing import Any
from urllib.parse import urlparse

from app.config import resolve_db_dsn

logger = logging.getLogger(__name__)


def _parse_host_port(dsn: str) -> tuple[str, int] | None:
    if not dsn:
        return None
    if dsn.startswith(("postgres://", "postgresql://")):
        parsed = urlparse(dsn)
        if parsed.hostname:
            return parsed.hostname, parsed.port or 5432
        return None
    host_m = re.search(r"(?:^|\s)host=([^\s]+)", dsn)
    port_m = re.search(r"(?:^|\s)port=(\d+)", dsn)
    if not host_m:
        return None
    return host_m.group(1), int(port_m.group(1)) if port_m else 5432


def _is_port_reachable(dsn: str, timeout: float = 0.4) -> bool:
    hp = _parse_host_port(dsn)
    if hp is None:
        return True
    try:
        with socket.create_connection(hp, timeout=timeout):
            return True
    except OSError:
        return False


class DictionaryDb:
    """Lightweight PostgreSQL reader for batch dictionary lookup and grammar points."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._pool = None
        self._retry_after = 0.0
        self._grammar_cache: list[dict[str, Any]] | None = None

    def _get_pool(self):
        if self._pool is not None:
            return self._pool
        if time.monotonic() < self._retry_after:
            return None
        with self._lock:
            if self._pool is not None:
                return self._pool
            if time.monotonic() < self._retry_after:
                return None
            dsn = resolve_db_dsn()
            if not dsn:
                logger.warning("No database DSN configured; DB lookup disabled.")
                self._retry_after = time.monotonic() + 30.0
                return None
            if not _is_port_reachable(dsn, timeout=0.4):
                logger.warning("Database port unreachable; pausing DB retries for 30s.")
                self._retry_after = time.monotonic() + 30.0
                return None
            from psycopg_pool import ConnectionPool

            pool = ConnectionPool(
                conninfo=dsn,
                min_size=1,
                max_size=4,
                timeout=2.0,
                kwargs={"connect_timeout": 2},
                open=True,
            )
            self._pool = pool
            return self._pool

    def health(self) -> str:
        try:
            pool = self._get_pool()
            if pool is None:
                return "unavailable"
            with pool.connection() as conn:
                with conn.cursor() as cur:
                    cur.execute("SELECT 1")
                    cur.fetchone()
            return "ready"
        except Exception as exc:
            logger.warning("DB health check failed: %s", exc)
            return "unavailable"

    def lookup_exact_example(self, text: str, direction: str = "ja-vi") -> str | None:
        """Return an exact bilingual example translation from dictionary.sense_examples if present."""
        cleaned = (text or "").strip()
        if not cleaned or len(cleaned) > 180:
            return None
        try:
            pool = self._get_pool()
            if pool is None:
                return None
            with pool.connection() as conn:
                with conn.cursor() as cur:
                    if direction == "ja-vi":
                        cur.execute(
                            """
                            SELECT vietnamese
                            FROM dictionary.sense_examples
                            WHERE btrim(japanese) = %s
                              AND vietnamese IS NOT NULL
                              AND btrim(vietnamese) <> ''
                            ORDER BY (review_status = 'reviewed') DESC, id
                            LIMIT 1
                            """,
                            (cleaned,),
                        )
                    else:
                        cur.execute(
                            """
                            SELECT japanese
                            FROM dictionary.sense_examples
                            WHERE lower(btrim(vietnamese)) = lower(%s)
                              AND japanese IS NOT NULL
                              AND btrim(japanese) <> ''
                            ORDER BY (review_status = 'reviewed') DESC, id
                            LIMIT 1
                            """,
                            (cleaned,),
                        )
                    row = cur.fetchone()
                    if row and row[0]:
                        return str(row[0]).strip()
            return None
        except Exception as exc:
            logger.debug("lookup_exact_example failed: %s", exc)
            return None

    def lookup_exact_word(self, text: str, direction: str = "ja-vi") -> dict[str, Any] | None:
        """Exact single-word / short dictionary term lookup for natural ja-vi translations.

        Prevents NMT homonym blunders such as `文章`/`ぶんしょう` -> `"sentence"` -> `"bản án"`.
        """
        cleaned = (text or "").strip().strip("。！？!?、，,.「」『』()（） ")
        if not cleaned or len(cleaned) > 14 or direction != "ja-vi":
            return None
        try:
            pool = self._get_pool()
            if pool is None:
                return None
            with pool.connection() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT
                            e.id,
                            e.han_viet_display,
                            COALESCE(
                                (SELECT wf.text FROM dictionary.entry_forms wf
                                 WHERE wf.entry_id = e.id AND wf.kind = 'written'
                                 ORDER BY wf.display_order, wf.id LIMIT 1),
                                (SELECT rf.text FROM dictionary.entry_forms rf
                                 WHERE rf.entry_id = e.id AND rf.kind = 'reading'
                                 ORDER BY rf.display_order, rf.id LIMIT 1)
                            ) AS headword,
                            (SELECT rf.text FROM dictionary.entry_forms rf
                             WHERE rf.entry_id = e.id AND rf.kind = 'reading'
                             ORDER BY rf.display_order, rf.id LIMIT 1) AS reading,
                            ARRAY(
                                SELECT g.text
                                FROM dictionary.entry_senses s
                                JOIN dictionary.sense_glosses g ON g.sense_id = s.id
                                WHERE s.entry_id = e.id AND s.is_active
                                  AND g.lang = 'vi' AND g.is_published
                                ORDER BY s.display_order, g.display_order, g.id
                                LIMIT 3
                            ) AS glosses_vi
                        FROM dictionary.entry_forms f
                        JOIN dictionary.entries e ON e.id = f.entry_id AND e.is_active
                        WHERE (f.text = %s OR f.lookup_key = %s)
                          AND EXISTS (
                              SELECT 1 FROM dictionary.entry_senses s
                              JOIN dictionary.sense_glosses g ON g.sense_id = s.id
                              WHERE s.entry_id = e.id AND s.is_active
                                AND g.lang = 'vi' AND g.is_published
                          )
                        ORDER BY
                            CASE WHEN f.text = %s AND f.kind = 'written' THEN 0
                                 WHEN f.text = %s AND f.kind = 'reading' THEN 1
                                 ELSE 2 END,
                            e.jlpt_level DESC NULLS LAST,
                            e.frequency_rank ASC NULLS LAST,
                            e.id ASC
                        LIMIT 1
                        """,
                        (cleaned, cleaned, cleaned, cleaned),
                    )
                    row = cur.fetchone()
                    if not row or not row[4]:
                        return None
                    glosses = [str(g).strip() for g in row[4] if g and str(g).strip()]
                    if not glosses:
                        return None
                    return {
                        "entryId": str(row[0]),
                        "hanViet": row[1],
                        "headword": row[2] or cleaned,
                        "reading": row[3] or "",
                        "text": "; ".join(glosses),
                    }
        except Exception as exc:
            logger.debug("lookup_exact_word failed: %s", exc)
            return None

    def lookup_words(self, candidates: list[str]) -> dict[str, dict[str, Any]]:
        """Batch-lookup Japanese surface/lemma/reading strings against dictionary tables.

        Prefers entries with exact written match, published Vietnamese glosses, and
        common forms (avoiding rare archaic kanji when matching pure-kana words).
        """
        cleaned = list(dict.fromkeys(c.strip() for c in candidates if c and c.strip()))
        if not cleaned:
            return {}
        try:
            pool = self._get_pool()
            if pool is None:
                return {}
            sql = """
            WITH wanted AS (
                SELECT unnest(%s::text[]) AS key
            ),
            matched AS (
                SELECT
                    w.key AS matched_key,
                    e.id AS entry_id,
                    e.jlpt_level,
                    e.frequency_rank,
                    e.han_viet_display,
                    f.kind AS form_kind,
                    COALESCE(
                        (SELECT wf.text FROM dictionary.entry_forms wf
                         WHERE wf.entry_id = e.id AND wf.kind = 'written'
                         ORDER BY wf.display_order, wf.id LIMIT 1),
                        (SELECT rf.text FROM dictionary.entry_forms rf
                         WHERE rf.entry_id = e.id AND rf.kind = 'reading'
                         ORDER BY rf.display_order, rf.id LIMIT 1)
                    ) AS headword,
                    (SELECT rf.text FROM dictionary.entry_forms rf
                     WHERE rf.entry_id = e.id AND rf.kind = 'reading'
                     ORDER BY rf.display_order, rf.id LIMIT 1) AS reading,
                    (SELECT string_agg(g.text, '; ' ORDER BY s.display_order, g.display_order, g.id)
                     FROM dictionary.entry_senses s
                     JOIN dictionary.sense_glosses g ON g.sense_id = s.id
                     WHERE s.entry_id = e.id AND s.is_active AND g.lang = 'vi' AND g.is_published
                    ) AS meanings_vi,
                    (SELECT string_agg(DISTINCT g.text, '; ')
                     FROM dictionary.entry_senses s
                     JOIN dictionary.sense_glosses g ON g.sense_id = s.id
                     WHERE s.entry_id = e.id AND s.is_active AND g.lang = 'en'
                    ) AS meanings_en,
                    (SELECT s.part_of_speech
                     FROM dictionary.entry_senses s
                     WHERE s.entry_id = e.id AND s.is_active
                     ORDER BY s.display_order, s.id LIMIT 1) AS pos,
                    EXISTS (
                        SELECT 1 FROM dictionary.entry_senses s
                        JOIN dictionary.sense_glosses g ON g.sense_id = s.id
                        WHERE s.entry_id = e.id AND s.is_active AND g.lang = 'vi' AND g.is_published
                    ) AS has_vi,
                    ROW_NUMBER() OVER (
                        PARTITION BY w.key
                        ORDER BY
                            EXISTS (
                                SELECT 1 FROM dictionary.entry_senses s
                                JOIN dictionary.sense_glosses g ON g.sense_id = s.id
                                WHERE s.entry_id = e.id AND s.is_active AND g.lang = 'vi' AND g.is_published
                            ) DESC,
                            CASE WHEN f.text = w.key AND f.kind = 'written' THEN 0
                                 WHEN f.text = w.key AND f.kind = 'reading' AND NOT EXISTS (
                                     SELECT 1 FROM dictionary.entry_forms wf2
                                     WHERE wf2.entry_id = e.id AND wf2.kind = 'written'
                                 ) THEN 0
                                 WHEN f.text = w.key THEN 1
                                 ELSE 2 END,
                            CASE WHEN f.kind = 'written' THEN 0 ELSE 1 END,
                            e.jlpt_level DESC NULLS LAST,
                            e.frequency_rank ASC NULLS LAST,
                            e.id ASC
                    ) AS rn
                FROM wanted w
                JOIN dictionary.entry_forms f ON f.text = w.key OR f.lookup_key = w.key
                JOIN dictionary.entries e ON e.id = f.entry_id AND e.is_active
                WHERE EXISTS (
                    SELECT 1 FROM dictionary.entry_senses s
                    JOIN dictionary.sense_glosses g ON g.sense_id = s.id
                    WHERE s.entry_id = e.id AND s.is_active
                      AND ((g.lang = 'vi' AND g.is_published) OR g.lang = 'en')
                )
            )
            SELECT matched_key, entry_id, headword, reading, meanings_vi, meanings_en, pos, jlpt_level, han_viet_display
            FROM matched
            WHERE rn = 1;
            """
            # Graceful fallback if jlpt_level column doesn't exist yet
            result: dict[str, dict[str, Any]] = {}
            with pool.connection() as conn:
                with conn.cursor() as cur:
                    try:
                        cur.execute(sql, (cleaned,))
                    except Exception:
                        conn.rollback()
                        fallback_sql = sql.replace("e.jlpt_level,", "NULL::smallint AS jlpt_level,")
                        fallback_sql = fallback_sql.replace("e.frequency_rank,", "NULL::integer AS frequency_rank,")
                        fallback_sql = fallback_sql.replace("e.han_viet_display,", "NULL::text AS han_viet_display,")
                        fallback_sql = fallback_sql.replace("e.jlpt_level DESC NULLS LAST,", "")
                        fallback_sql = fallback_sql.replace("e.frequency_rank ASC NULLS LAST,", "")
                        cur.execute(fallback_sql, (cleaned,))
                    for row in cur.fetchall():
                        matched_key, entry_id, headword, reading, meanings_vi, meanings_en, pos, jlpt_level, han_viet = row
                        # Shorten overly long glosses nicely for analysis chips
                        meaning = meanings_vi or meanings_en or ""
                        if len(meaning) > 160:
                            meaning = meaning[:157].rstrip(" ;,") + "…"
                        pos_val = pos[0] if isinstance(pos, list) and pos else (str(pos) if pos else "")
                        result[matched_key] = {
                            "entryId": str(entry_id),
                            "headword": headword or matched_key,
                            "reading": reading or "",
                            "meaningVi": meaning,
                            "hasVi": bool(meanings_vi),
                            "pos": pos_val,
                            "hanViet": han_viet or None,
                            "jlptLevel": f"N{jlpt_level}" if jlpt_level else None,
                        }
            return result
        except Exception as exc:
            logger.warning("lookup_words failed: %s", exc)
            return {}

    def load_grammar_points(self, force_reload: bool = False) -> list[dict[str, Any]]:
        if self._grammar_cache is not None and not force_reload:
            return self._grammar_cache
        try:
            pool = self._get_pool()
            if pool is None:
                return []
            with pool.connection() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT slug, level, title, meaning, structure, note, pattern, lemma_rule, examples
                        FROM dictionary.grammar_points
                        ORDER BY sort_order, id
                        """
                    )
                    rows = []
                    for slug, level, title, meaning, structure, note, pattern, lemma_rule, examples in cur.fetchall():
                        rows.append(
                            {
                                "id": slug,
                                "level": level,
                                "title": title,
                                "meaning": meaning,
                                "structure": structure,
                                "note": note or "",
                                "pattern": pattern or "",
                                "lemmaRule": lemma_rule or "",
                                "examples": examples if isinstance(examples, list) else [],
                            }
                        )
                    self._grammar_cache = rows
                    return rows
        except Exception as exc:
            logger.warning("load_grammar_points failed (falling back to empty): %s", exc)
            return []

    def close(self) -> None:
        if self._pool is not None:
            self._pool.close()
            self._pool = None


db = DictionaryDb()
