CREATE SCHEMA auth;
CREATE SCHEMA dictionary;
CREATE TABLE auth.users (
 id uuid PRIMARY KEY, display_name varchar(100) NOT NULL,
 email varchar(320), avatar_url text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE auth.external_logins (
 provider varchar(32) NOT NULL, subject varchar(255) NOT NULL,
 user_id uuid NOT NULL REFERENCES auth.users(id), PRIMARY KEY(provider,subject)
);
CREATE INDEX external_logins_user ON auth.external_logins(user_id);
CREATE TABLE dictionary.sources (
 id uuid PRIMARY KEY, code varchar(64) NOT NULL UNIQUE, name text NOT NULL,
 url text, license_label text, attribution text NOT NULL
);
CREATE TABLE dictionary.import_runs (
 id uuid PRIMARY KEY, source_id uuid NOT NULL REFERENCES dictionary.sources(id),
 version text NOT NULL, sha256 char(64) NOT NULL, imported_at timestamptz NOT NULL DEFAULT now(),
 summary jsonb NOT NULL, UNIQUE(source_id,sha256)
);
CREATE TABLE dictionary.entries (
 id uuid PRIMARY KEY, source_id uuid NOT NULL REFERENCES dictionary.sources(id),
 external_key text NOT NULL, is_active boolean NOT NULL DEFAULT true, UNIQUE(source_id,external_key)
);
CREATE TABLE dictionary.entry_forms (
 id uuid PRIMARY KEY, entry_id uuid NOT NULL REFERENCES dictionary.entries(id),
 kind varchar(8) NOT NULL CHECK (kind IN ('written','reading')), text text NOT NULL CHECK (btrim(text) <> ''),
 lookup_key text NOT NULL CHECK (lookup_key <> ''), display_order int NOT NULL CHECK(display_order >= 0),
 UNIQUE(entry_id,kind,text), UNIQUE(entry_id,id)
);
CREATE TABLE dictionary.form_readings (
 entry_id uuid NOT NULL, written_form_id uuid NOT NULL, reading_form_id uuid NOT NULL,
 PRIMARY KEY(entry_id,written_form_id,reading_form_id),
 FOREIGN KEY(entry_id,written_form_id) REFERENCES dictionary.entry_forms(entry_id,id),
 FOREIGN KEY(entry_id,reading_form_id) REFERENCES dictionary.entry_forms(entry_id,id),
 CHECK(written_form_id <> reading_form_id)
);
CREATE TABLE dictionary.entry_senses (
 id uuid PRIMARY KEY, entry_id uuid NOT NULL REFERENCES dictionary.entries(id), stable_key text NOT NULL,
 display_order int NOT NULL CHECK(display_order >= 0), part_of_speech text[] NOT NULL, note text,
 is_active boolean NOT NULL DEFAULT true, UNIQUE(entry_id,stable_key), UNIQUE(entry_id,id)
);
CREATE TABLE dictionary.sense_forms (
 entry_id uuid NOT NULL, sense_id uuid NOT NULL, form_id uuid NOT NULL,
 PRIMARY KEY(entry_id,sense_id,form_id),
 FOREIGN KEY(entry_id,sense_id) REFERENCES dictionary.entry_senses(entry_id,id),
 FOREIGN KEY(entry_id,form_id) REFERENCES dictionary.entry_forms(entry_id,id)
);
CREATE TABLE dictionary.sense_glosses (
 id uuid PRIMARY KEY, sense_id uuid NOT NULL REFERENCES dictionary.entry_senses(id),
 source_id uuid NOT NULL REFERENCES dictionary.sources(id), lang varchar(12) NOT NULL,
 text text NOT NULL CHECK(btrim(text) <> ''), lookup_key text NOT NULL,
 display_order int NOT NULL CHECK(display_order >= 0), is_published boolean NOT NULL DEFAULT false,
 UNIQUE(sense_id,source_id,lang,text)
);
CREATE TABLE dictionary.sense_examples (
 id uuid PRIMARY KEY, sense_id uuid NOT NULL REFERENCES dictionary.entry_senses(id),
 source_id uuid NOT NULL REFERENCES dictionary.sources(id), external_key text NOT NULL,
 japanese text NOT NULL CHECK(btrim(japanese) <> ''), vietnamese text,
 UNIQUE(sense_id,source_id,external_key)
);
CREATE TABLE dictionary.kanji (
 character text PRIMARY KEY CHECK(char_length(character)=1),
 source_id uuid NOT NULL REFERENCES dictionary.sources(id), on_readings text[] NOT NULL,
 kun_readings text[] NOT NULL, han_viet text, meanings_vi text[] NOT NULL,
 stroke_count smallint CHECK(stroke_count > 0)
);
CREATE TABLE dictionary.form_kanji (
 form_id uuid NOT NULL REFERENCES dictionary.entry_forms(id), position int NOT NULL CHECK(position>=0),
 character text NOT NULL REFERENCES dictionary.kanji(character), PRIMARY KEY(form_id,position)
);
CREATE TABLE dictionary.sense_relations (
 from_sense_id uuid NOT NULL REFERENCES dictionary.entry_senses(id),
 to_sense_id uuid NOT NULL REFERENCES dictionary.entry_senses(id),
 source_id uuid NOT NULL REFERENCES dictionary.sources(id), kind varchar(12) NOT NULL CHECK(kind IN ('synonym','near','related')),
 note text, PRIMARY KEY(from_sense_id,to_sense_id,kind,source_id), CHECK(from_sense_id<>to_sense_id)
);
CREATE INDEX form_lookup ON dictionary.entry_forms(lookup_key text_pattern_ops);
CREATE INDEX gloss_vi_lookup ON dictionary.sense_glosses(lookup_key text_pattern_ops) WHERE lang='vi' AND is_published;
CREATE INDEX form_readings_reverse ON dictionary.form_readings(entry_id,reading_form_id);
CREATE INDEX sense_forms_reverse ON dictionary.sense_forms(entry_id,form_id);
CREATE INDEX gloss_source ON dictionary.sense_glosses(source_id);
CREATE INDEX example_source ON dictionary.sense_examples(source_id);
CREATE INDEX kanji_source ON dictionary.kanji(source_id);
CREATE INDEX form_kanji_character ON dictionary.form_kanji(character);
CREATE INDEX relation_target ON dictionary.sense_relations(to_sense_id);
CREATE INDEX relation_source ON dictionary.sense_relations(source_id);
CREATE VIEW dictionary.published_senses AS
 SELECT s.* FROM dictionary.entry_senses s JOIN dictionary.entries e ON e.id=s.entry_id
 WHERE e.is_active AND s.is_active AND EXISTS (
  SELECT 1 FROM dictionary.sense_glosses g WHERE g.sense_id=s.id AND g.lang='vi' AND g.is_published
 );
