using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
namespace Kotoba.Infrastructure.Persistence.Migrations;
[DbContext(typeof(KotobaDbContext))]
[Migration("20261123000300_Learning")]
public sealed class Learning:Migration
{
    protected override void Up(MigrationBuilder b)=>b.Sql("""
        CREATE SCHEMA study;
        CREATE TABLE study.decks(id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
          name varchar(100) NOT NULL CHECK(btrim(name)<>''),description varchar(1000) NOT NULL DEFAULT '',created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(user_id,id));
        CREATE UNIQUE INDEX deck_name ON study.decks(user_id,lower(name));
        CREATE TABLE study.cards(id uuid PRIMARY KEY,user_id uuid NOT NULL,deck_id uuid NOT NULL,
          front varchar(500) NOT NULL CHECK(btrim(front)<>''),reading varchar(500) NOT NULL DEFAULT '',back varchar(10000) NOT NULL CHECK(btrim(back)<>''),
          example varchar(3000) NOT NULL DEFAULT '',translation varchar(3000) NOT NULL DEFAULT '',entry_id uuid,sense_id uuid,source_snapshot jsonb NOT NULL DEFAULT '{}',
          identity_key text NOT NULL,version bigint NOT NULL DEFAULT 0,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
          FOREIGN KEY(user_id,deck_id) REFERENCES study.decks(user_id,id) ON DELETE CASCADE,
          FOREIGN KEY(entry_id,sense_id) REFERENCES dictionary.entry_senses(entry_id,id) ON DELETE SET NULL,
          UNIQUE(deck_id,identity_key),UNIQUE(user_id,id));
        CREATE INDEX cards_owner_deck ON study.cards(user_id,deck_id,created_at,id);
        CREATE TABLE study.card_schedules(card_id uuid PRIMARY KEY,user_id uuid NOT NULL,
          repetitions int NOT NULL DEFAULT 0 CHECK(repetitions>=0),interval_days int NOT NULL DEFAULT 0 CHECK(interval_days>=0),ease double precision NOT NULL DEFAULT 2.5 CHECK(ease>=1.3),
          due_at timestamptz NOT NULL DEFAULT now(),learning boolean NOT NULL DEFAULT false,
          FOREIGN KEY(user_id,card_id) REFERENCES study.cards(user_id,id) ON DELETE CASCADE);
        CREATE INDEX schedule_due ON study.card_schedules(user_id,due_at,card_id);
        CREATE TABLE study.review_logs(id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,card_id uuid REFERENCES study.cards(id) ON DELETE SET NULL,
          request_id uuid NOT NULL,grade smallint NOT NULL CHECK(grade BETWEEN 0 AND 5),reviewed_at timestamptz NOT NULL,
          local_day date NOT NULL,time_zone text NOT NULL,before_state jsonb NOT NULL,result jsonb NOT NULL,UNIQUE(user_id,request_id));
        CREATE INDEX reviews_user_date ON study.review_logs(user_id,reviewed_at DESC);
        CREATE TABLE study.reminder_settings(user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
          enabled boolean NOT NULL DEFAULT false,minute_of_day int NOT NULL DEFAULT 1200 CHECK(minute_of_day BETWEEN 0 AND 1439),
          time_zone text NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',next_run_at timestamptz);
        CREATE INDEX reminder_next ON study.reminder_settings(next_run_at) WHERE enabled;
        CREATE TABLE study.push_keys(id boolean PRIMARY KEY DEFAULT true CHECK(id),public_key text NOT NULL,encrypted_private_key text NOT NULL);
        CREATE TABLE study.push_subscriptions(id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
          endpoint text NOT NULL,p256dh text NOT NULL,auth text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
          UNIQUE(endpoint),UNIQUE(user_id,id));
        CREATE TABLE study.reminder_runs(id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
          local_day date NOT NULL,due_count int NOT NULL,status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sent','skipped','failed')),
          created_at timestamptz NOT NULL,next_attempt_at timestamptz NOT NULL,attempts int NOT NULL DEFAULT 0,last_error text,
          UNIQUE(user_id,local_day));
        CREATE TABLE study.push_deliveries(run_id uuid NOT NULL REFERENCES study.reminder_runs(id) ON DELETE CASCADE,
          subscription_id uuid NOT NULL REFERENCES study.push_subscriptions(id) ON DELETE CASCADE,sent_at timestamptz NOT NULL,
          PRIMARY KEY(run_id,subscription_id));
        """);
    protected override void Down(MigrationBuilder b)=>b.Sql("DROP SCHEMA study CASCADE;");
}
