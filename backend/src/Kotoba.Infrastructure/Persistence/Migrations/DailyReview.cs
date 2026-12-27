using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Kotoba.Infrastructure.Persistence.Migrations;

[DbContext(typeof(KotobaDbContext))]
[Migration("20261208000100_DailyReview")]
public sealed class DailyReview : Migration
{
    protected override void Up(MigrationBuilder builder) => builder.Sql("""
        CREATE TABLE study.review_days (
          user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
          local_day date NOT NULL,
          review_count bigint NOT NULL CHECK (review_count > 0),
          PRIMARY KEY (user_id, local_day)
        );
        INSERT INTO study.review_days(user_id, local_day, review_count)
          SELECT user_id, local_day, count(*) FROM study.review_logs GROUP BY user_id, local_day;

        CREATE TABLE study.review_receipts (
          card_id uuid PRIMARY KEY,
          user_id uuid NOT NULL,
          request_id uuid NOT NULL,
          result jsonb NOT NULL,
          UNIQUE (user_id, request_id),
          FOREIGN KEY (user_id, card_id) REFERENCES study.cards(user_id, id) ON DELETE CASCADE
        );
        """);

    protected override void Down(MigrationBuilder builder) =>
        builder.Sql("DROP TABLE study.review_receipts, study.review_days;");
}
