using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
namespace Kotoba.Infrastructure.Persistence.Migrations;

[DbContext(typeof(KotobaDbContext))]
[Migration("20261123000100_SourcePolicy")]
public sealed class SourcePolicy : Migration
{
    protected override void Up(MigrationBuilder b) => b.Sql("""
        CREATE OR REPLACE VIEW dictionary.published_senses AS
        SELECT s.id,s.entry_id,s.stable_key,s.display_order,s.part_of_speech,s.note,s.is_active
        FROM dictionary.entry_senses s JOIN dictionary.entries e ON e.id=s.entry_id
        JOIN dictionary.sources src ON src.id=e.source_id
        WHERE src.code='jmdict' AND e.is_active AND s.is_active AND EXISTS (
          SELECT 1 FROM dictionary.sense_glosses g WHERE g.sense_id=s.id
          AND (g.lang='en' OR (g.lang='vi' AND g.is_published)));
        CREATE INDEX gloss_sense_language ON dictionary.sense_glosses(sense_id,lang);
        """);
    protected override void Down(MigrationBuilder b) => throw new NotSupportedException("Restore the source-policy backup with its matching application version.");
}
