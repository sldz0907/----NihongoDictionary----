using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Kotoba.Infrastructure.Persistence.Migrations;

[DbContext(typeof(KotobaDbContext))]
[Migration("20261110000200_LongGlossIndexes")]
public sealed class LongGlossIndexes : Migration
{
    protected override void Up(MigrationBuilder builder) => builder.Sql("""
        ALTER TABLE dictionary.sense_glosses DROP CONSTRAINT sense_glosses_sense_id_source_id_lang_text_key;
        CREATE UNIQUE INDEX sense_gloss_identity ON dictionary.sense_glosses(sense_id, source_id, lang, md5(text));
        DROP INDEX dictionary.gloss_vi_lookup;
        CREATE INDEX gloss_vi_lookup ON dictionary.sense_glosses(lookup_key text_pattern_ops)
          WHERE lang='vi' AND is_published AND octet_length(lookup_key) <= 2048;
        """);

    protected override void Down(MigrationBuilder builder) => builder.Sql("""
        DROP INDEX dictionary.gloss_vi_lookup;
        CREATE INDEX gloss_vi_lookup ON dictionary.sense_glosses(lookup_key text_pattern_ops)
          WHERE lang='vi' AND is_published;
        DROP INDEX dictionary.sense_gloss_identity;
        ALTER TABLE dictionary.sense_glosses
          ADD UNIQUE(sense_id,source_id,lang,text);
        """);
}
