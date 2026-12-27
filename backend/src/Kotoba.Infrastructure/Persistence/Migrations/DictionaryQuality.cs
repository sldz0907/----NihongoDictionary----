using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Kotoba.Infrastructure.Persistence.Migrations;

[DbContext(typeof(KotobaDbContext))]
[Migration("20261118000100_DictionaryQuality")]
public sealed class DictionaryQuality : Migration
{
    protected override void Up(MigrationBuilder b) => b.Sql("""
        ALTER TABLE dictionary.entry_senses ADD COLUMN source_payload jsonb NOT NULL DEFAULT '{}';
        ALTER TABLE dictionary.kanji ADD COLUMN meanings_en text[] NOT NULL DEFAULT '{}';
        ALTER TABLE dictionary.sense_examples ADD COLUMN english text;
        ALTER TABLE dictionary.sense_examples ADD COLUMN review_status text NOT NULL DEFAULT 'unreviewed';
        ALTER TABLE dictionary.sense_relations DROP CONSTRAINT sense_relations_kind_check;
        ALTER TABLE dictionary.sense_relations ADD CONSTRAINT sense_relations_kind_check CHECK(kind IN ('synonym','near','related','antonym'));
        CREATE OR REPLACE VIEW dictionary.published_senses AS
          SELECT s.id,s.entry_id,s.stable_key,s.display_order,s.part_of_speech,s.note,s.is_active
          FROM dictionary.entry_senses s JOIN dictionary.entries e ON e.id=s.entry_id
          WHERE e.is_active AND s.is_active AND EXISTS (
            SELECT 1 FROM dictionary.sense_glosses g WHERE g.sense_id=s.id
            AND ((g.lang='vi' AND g.is_published) OR g.lang='en'));
        CREATE INDEX sense_entry_active ON dictionary.entry_senses(entry_id) WHERE is_active;
        """);

    protected override void Down(MigrationBuilder b) => throw new NotSupportedException("Restore the pre-migration backup to retain translation metadata safely.");
}
