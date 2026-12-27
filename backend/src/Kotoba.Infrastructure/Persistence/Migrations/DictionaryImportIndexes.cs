using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
namespace Kotoba.Infrastructure.Persistence.Migrations;

[DbContext(typeof(KotobaDbContext))]
[Migration("20261123000200_DictionaryImportIndexes")]
public sealed class DictionaryImportIndexes : Migration
{
    protected override void Up(MigrationBuilder b) => b.Sql("CREATE INDEX IF NOT EXISTS sense_forms_by_sense ON dictionary.sense_forms(sense_id);");
    protected override void Down(MigrationBuilder b) => b.Sql("DROP INDEX IF EXISTS dictionary.sense_forms_by_sense;");
}
