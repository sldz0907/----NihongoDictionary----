using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Kotoba.Infrastructure.Persistence.Migrations;

[DbContext(typeof(KotobaDbContext))]
[Migration("20261226000100_AiAndSearchOptimization")]
public sealed class AiAndSearchOptimization : Migration
{
    protected override void Up(MigrationBuilder b) => b.Sql("""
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
        """);

    protected override void Down(MigrationBuilder b) => b.Sql("""
        DROP TABLE IF EXISTS dictionary.grammar_points;
        DROP INDEX IF EXISTS dictionary.gloss_vi_lookup_trgm_idx;
        DROP INDEX IF EXISTS dictionary.entry_forms_lookup_trgm_idx;
        DROP INDEX IF EXISTS dictionary.entries_jlpt_freq_idx;
        ALTER TABLE dictionary.entries
            DROP COLUMN IF EXISTS frequency_rank,
            DROP COLUMN IF EXISTS jlpt_level;
        """);
}
