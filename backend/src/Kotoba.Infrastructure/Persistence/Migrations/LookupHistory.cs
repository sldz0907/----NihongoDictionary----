using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
namespace Kotoba.Infrastructure.Persistence.Migrations;
[DbContext(typeof(KotobaDbContext))]
[Migration("20261118000200_LookupHistory")]
public sealed class LookupHistory : Migration
{
    protected override void Up(MigrationBuilder b) => b.Sql("""
        CREATE TABLE auth.lookup_history (
          user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
          entry_id uuid NOT NULL REFERENCES dictionary.entries(id),
          opened_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,entry_id));
        CREATE INDEX lookup_history_recent ON auth.lookup_history(user_id,opened_at DESC);
        """);
    protected override void Down(MigrationBuilder b) => b.DropTable("lookup_history","auth");
}
