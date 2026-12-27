using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Kotoba.Infrastructure.Persistence.Migrations;

[DbContext(typeof(KotobaDbContext))]
[Migration("20261110000100_Initial")]
public sealed class Initial : Migration
{
    protected override void Up(MigrationBuilder builder) => builder.Sql(SqlFiles.Read("Initial"));
    protected override void Down(MigrationBuilder builder)
    {
        builder.Sql("DROP SCHEMA dictionary CASCADE; DROP SCHEMA auth CASCADE;");
    }
}
