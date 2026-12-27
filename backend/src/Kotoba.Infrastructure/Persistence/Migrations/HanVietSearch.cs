using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Kotoba.Infrastructure.Persistence.Migrations;

[DbContext(typeof(KotobaDbContext))]
[Migration("20261226000200_HanVietSearch")]
public sealed class HanVietSearch : Migration
{
    protected override void Up(MigrationBuilder b) => b.Sql("""
        ALTER TABLE dictionary.entries
            ADD COLUMN IF NOT EXISTS han_viet_display text,
            ADD COLUMN IF NOT EXISTS han_viet_lookup text;

        CREATE INDEX IF NOT EXISTS entries_han_viet_lookup_idx
            ON dictionary.entries(han_viet_lookup text_pattern_ops)
            WHERE han_viet_lookup IS NOT NULL;

        CREATE INDEX IF NOT EXISTS entries_han_viet_trgm_idx
            ON dictionary.entries USING gin (han_viet_lookup gin_trgm_ops)
            WHERE han_viet_lookup IS NOT NULL;
        """);

    protected override void Down(MigrationBuilder b) => b.Sql("""
        DROP INDEX IF EXISTS dictionary.entries_han_viet_trgm_idx;
        DROP INDEX IF EXISTS dictionary.entries_han_viet_lookup_idx;
        ALTER TABLE dictionary.entries
            DROP COLUMN IF EXISTS han_viet_lookup,
            DROP COLUMN IF EXISTS han_viet_display;
        """);
}
