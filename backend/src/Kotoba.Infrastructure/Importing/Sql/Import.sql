DO $import$
DECLARE
 b jsonb; checksum text; origin text; version text; src jsonb; k jsonb; e jsonb; f jsonb;
 pair jsonb; s jsonb; g jsonb; ex jsonb; rel jsonb; x record; entry uuid; sense uuid; form uuid;
 batch_source uuid; target_entry uuid; target_sense uuid; scope_source uuid; new_entries int := 0; changed_entries int := 0;
BEGIN
 SELECT i.payload,i.checksum INTO STRICT b,checksum FROM kotoba_import_input i;
 origin := b->>'source'; version := b->>'version';
 IF coalesce(btrim(origin),'')='' OR coalesce(btrim(version),'')='' OR jsonb_typeof(b->'sources') IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'Import requires source, version and sources array'; END IF;
 batch_source := md5('source:' || origin)::uuid;
 IF EXISTS(SELECT 1 FROM dictionary.import_runs r WHERE r.source_id=batch_source AND r.sha256=checksum) THEN
   UPDATE kotoba_import_input SET report=jsonb_build_object('status','skipped','reason','checksum_already_imported');
   RETURN;
 END IF;
 IF (SELECT count(*)<>count(DISTINCT value->>'code') FROM jsonb_array_elements(b->'sources')) OR
    (SELECT count(*)<>count(DISTINCT value->>'key') FROM jsonb_array_elements(b->'entries'))
 THEN RAISE EXCEPTION 'Duplicate or missing source/entry key'; END IF;
 FOR src IN SELECT value FROM jsonb_array_elements(b->'sources') LOOP
   INSERT INTO dictionary.sources(id,code,name,url,license_label,attribution)
   VALUES(md5('source:' || (src->>'code'))::uuid,src->>'code',src->>'name',src->>'url',src->>'license',src->>'attribution')
   ON CONFLICT(code) DO UPDATE SET name=excluded.name,url=excluded.url,license_label=excluded.license_label,attribution=excluded.attribution;
 END LOOP;
 FOR k IN SELECT value FROM jsonb_array_elements(coalesce(b->'kanji','[]')) LOOP
   INSERT INTO dictionary.kanji(character,source_id,on_readings,kun_readings,han_viet,meanings_vi,stroke_count) VALUES(k->>'character',md5('source:' || coalesce(k->>'source',origin))::uuid,
     ARRAY(SELECT jsonb_array_elements_text(coalesce(k->'on','[]'))),
     ARRAY(SELECT jsonb_array_elements_text(coalesce(k->'kun','[]'))),k->>'hanViet',
     ARRAY(SELECT jsonb_array_elements_text(coalesce(k->'meaningsVi','[]'))),(k->>'strokes')::smallint)
   ON CONFLICT(character) DO UPDATE SET source_id=excluded.source_id,on_readings=excluded.on_readings,kun_readings=excluded.kun_readings,
     han_viet=excluded.han_viet,
     meanings_vi=CASE WHEN cardinality(excluded.meanings_vi)>0 THEN excluded.meanings_vi ELSE dictionary.kanji.meanings_vi END,
     stroke_count=excluded.stroke_count
   WHERE dictionary.kanji.source_id=excluded.source_id OR coalesce(k->>'source',origin)='kanjidic2';
   UPDATE dictionary.kanji SET meanings_en=ARRAY(SELECT jsonb_array_elements_text(k->'meaningsEn'))
   WHERE character=k->>'character' AND k ? 'meaningsEn';
 END LOOP;
 IF jsonb_array_length(b->'entries')=0 THEN
   INSERT INTO dictionary.form_kanji(form_id,position,character)
   SELECT f.id,cp.ordinality-1,kj.character
   FROM dictionary.entry_forms f
   CROSS JOIN LATERAL regexp_split_to_table(f.text,'') WITH ORDINALITY AS cp(character,ordinality)
   JOIN dictionary.kanji kj ON kj.character=cp.character
   WHERE f.kind='written'
   ON CONFLICT(form_id,position) DO NOTHING;
 END IF;
 IF NOT coalesce((b->>'relationsOnly')::boolean,false) THEN
 FOR e IN SELECT value FROM jsonb_array_elements(b->'entries') LOOP
   IF coalesce(btrim(e->>'key'),'')='' OR jsonb_array_length(e->'forms')=0 OR jsonb_array_length(e->'senses')=0 OR
      NOT EXISTS(SELECT 1 FROM jsonb_array_elements(e->'forms') f0 WHERE f0->>'kind'='reading')
   THEN RAISE EXCEPTION 'Entry % needs a key, reading and sense',e->>'key'; END IF;
   IF (SELECT count(*)<>count(DISTINCT (value->>'kind',value->>'text')) FROM jsonb_array_elements(e->'forms')) OR
      (SELECT count(*)<>count(DISTINCT value->>'key') FROM jsonb_array_elements(e->'senses'))
   THEN RAISE EXCEPTION 'Duplicate form or sense in entry %',e->>'key'; END IF;
   entry := md5(jsonb_build_array('entry',origin,e->>'key')::text)::uuid;
   IF EXISTS(SELECT 1 FROM dictionary.entries q WHERE q.id=entry) THEN changed_entries:=changed_entries+1;
   ELSE new_entries:=new_entries+1; END IF;
   INSERT INTO dictionary.entries VALUES(entry,batch_source,e->>'key',coalesce((e->>'active')::boolean,true))
   ON CONFLICT(id) DO UPDATE SET is_active=excluded.is_active;
   IF EXISTS(SELECT 1 FROM dictionary.entry_forms old WHERE old.entry_id=entry
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(e->'forms') incoming WHERE incoming->>'text'=old.text AND incoming->>'kind'=old.kind))
   THEN RAISE EXCEPTION 'Removed form in entry % needs review',e->>'key'; END IF;
   IF EXISTS(SELECT 1 FROM dictionary.entry_senses old WHERE old.entry_id=entry
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(e->'senses') incoming WHERE incoming->>'key'=old.stable_key))
   THEN RAISE EXCEPTION 'Removed sense in entry % needs review; retire it explicitly',e->>'key'; END IF;
   FOR x IN SELECT value, ordinality FROM jsonb_array_elements(e->'forms') WITH ORDINALITY LOOP
     f := x.value;
     form := md5(jsonb_build_array('form',entry,f->>'kind',f->>'text')::text)::uuid;
     INSERT INTO dictionary.entry_forms VALUES(form,entry,f->>'kind',f->>'text',f->>'lookupKey',x.ordinality-1)
     ON CONFLICT(id) DO UPDATE SET lookup_key=excluded.lookup_key,display_order=excluded.display_order;
     DELETE FROM dictionary.form_kanji WHERE form_id=form;
     IF f->>'kind'='written' THEN
       INSERT INTO dictionary.form_kanji
       SELECT form,n-1,ch FROM regexp_split_to_table(f->>'text','') WITH ORDINALITY AS cp(ch,n)
       JOIN dictionary.kanji kj ON kj.character=cp.ch;
     END IF;
   END LOOP;
   DELETE FROM dictionary.form_readings WHERE entry_id=entry;
   FOR pair IN SELECT value FROM jsonb_array_elements(coalesce(e->'pairs','[]')) LOOP
     INSERT INTO dictionary.form_readings VALUES(
       entry,
       (SELECT id FROM dictionary.entry_forms WHERE entry_id=entry AND kind='written' AND text=pair->>0),
       (SELECT id FROM dictionary.entry_forms WHERE entry_id=entry AND kind='reading' AND text=pair->>1));
   END LOOP;
   IF origin <> 'jmdict' AND EXISTS(SELECT 1 FROM dictionary.entry_forms w WHERE w.entry_id=entry AND w.kind='written'
      AND NOT EXISTS(SELECT 1 FROM dictionary.form_readings p WHERE p.entry_id=w.entry_id AND p.written_form_id=w.id))
   THEN RAISE EXCEPTION 'Written form has no reading in %',e->>'key'; END IF;
   FOR x IN SELECT value,ordinality FROM jsonb_array_elements(e->'senses') WITH ORDINALITY LOOP
     s := x.value;
     IF coalesce(btrim(s->>'key'),'')='' THEN RAISE EXCEPTION 'Sense key missing'; END IF;
     sense := md5(jsonb_build_array('sense',entry,s->>'key')::text)::uuid;
     INSERT INTO dictionary.entry_senses(id,entry_id,stable_key,display_order,part_of_speech,note,is_active) VALUES(sense,entry,s->>'key',x.ordinality-1,
       ARRAY(SELECT jsonb_array_elements_text(coalesce(s->'pos','[]'))),s->>'note',coalesce((s->>'active')::boolean,true))
     ON CONFLICT(id) DO UPDATE SET display_order=excluded.display_order,part_of_speech=excluded.part_of_speech,
       note=excluded.note,is_active=excluded.is_active;
     UPDATE dictionary.entry_senses SET source_payload=coalesce(s->'sourcePayload',source_payload) WHERE id=sense;
     DELETE FROM dictionary.sense_forms WHERE sense_id=sense;
     FOR f IN SELECT value FROM jsonb_array_elements(coalesce(s->'applicableForms','[]')) LOOP
       INSERT INTO dictionary.sense_forms VALUES(entry,sense,
         (SELECT id FROM dictionary.entry_forms WHERE entry_id=entry AND kind=f->>0 AND text=f->>1));
     END LOOP;
     IF coalesce((s->>'active')::boolean,true) AND NOT EXISTS(
        SELECT 1 FROM dictionary.entry_forms r
        LEFT JOIN dictionary.form_readings p ON p.entry_id=r.entry_id AND p.reading_form_id=r.id
        LEFT JOIN dictionary.entry_forms w ON w.id=p.written_form_id
        WHERE r.entry_id=entry AND r.kind='reading'
          AND (NOT EXISTS(SELECT 1 FROM dictionary.sense_forms sf JOIN dictionary.entry_forms ff ON ff.id=sf.form_id WHERE sf.sense_id=sense AND ff.kind='reading')
               OR EXISTS(SELECT 1 FROM dictionary.sense_forms sf WHERE sf.sense_id=sense AND sf.form_id=r.id))
          AND (NOT EXISTS(SELECT 1 FROM dictionary.sense_forms sf JOIN dictionary.entry_forms ff ON ff.id=sf.form_id WHERE sf.sense_id=sense AND ff.kind='written')
               OR EXISTS(SELECT 1 FROM dictionary.sense_forms sf WHERE sf.sense_id=sense AND sf.form_id=w.id)))
     THEN RAISE EXCEPTION 'Sense % has no applicable reading/written combination',s->>'key'; END IF;
     IF origin='jmdict' AND coalesce((b->>'sourceOnly')::boolean,false) THEN
       DELETE FROM dictionary.sense_examples WHERE sense_id=sense AND source_id<>batch_source;
       DELETE FROM dictionary.sense_relations WHERE from_sense_id=sense AND source_id<>batch_source;
     END IF;
     -- Managed translations must not outlive their source fingerprint.
     -- Reviewed text stays in the translation cache; changed context requires review before reuse.
     IF origin='jmdict' AND s ? 'sourcePayload' THEN
       DELETE FROM dictionary.sense_glosses WHERE sense_id=sense AND lang='vi'
         AND source_id IN (md5('source:kotoba-translation')::uuid,md5('source:kotoba-vi')::uuid);
     END IF;
     FOR g IN SELECT DISTINCT jsonb_build_array(coalesce(value->>'source',origin),value->>'lang') FROM jsonb_array_elements(s->'glosses') LOOP
       DELETE FROM dictionary.sense_glosses
       WHERE sense_id=sense AND dictionary.sense_glosses.source_id=md5('source:' || (g->>0))::uuid AND lang=g->>1;
     END LOOP;
     FOR g IN SELECT value || jsonb_build_object('order',ordinality-1) FROM jsonb_array_elements(s->'glosses') WITH ORDINALITY LOOP
       IF coalesce(g->>'lang','') !~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$' OR btrim(g->>'lookupKey')='' THEN
         RAISE EXCEPTION 'Invalid gloss language or lookup key';
       END IF;
       scope_source := md5('source:' || coalesce(g->>'source',origin))::uuid;
       INSERT INTO dictionary.sense_glosses VALUES(
         md5(jsonb_build_array('gloss',sense,scope_source,g->>'lang',g->>'text')::text)::uuid,
         sense,scope_source,g->>'lang',g->>'text',g->>'lookupKey',(g->>'order')::int,coalesce((g->>'published')::boolean,false));
     END LOOP;
     DELETE FROM dictionary.sense_examples WHERE sense_id=sense AND dictionary.sense_examples.source_id=batch_source
       AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(s->'examples','[]')) i WHERE i->>'key'=external_key);
     FOR ex IN SELECT value FROM jsonb_array_elements(coalesce(s->'examples','[]')) LOOP
       scope_source := md5('source:' || coalesce(ex->>'source',origin))::uuid;
       INSERT INTO dictionary.sense_examples(id,sense_id,source_id,external_key,japanese,vietnamese) VALUES(md5(jsonb_build_array('example',sense,scope_source,ex->>'key')::text)::uuid,
         sense,scope_source,ex->>'key',ex->>'japanese',ex->>'vietnamese')
       ON CONFLICT(id) DO UPDATE SET japanese=excluded.japanese,vietnamese=excluded.vietnamese;
       UPDATE dictionary.sense_examples SET english=ex->>'english',review_status=coalesce(ex->>'reviewStatus','unreviewed')
       WHERE sense_id=sense AND source_id=scope_source AND external_key=ex->>'key';
     END LOOP;
     DELETE FROM dictionary.sense_relations WHERE from_sense_id=sense AND dictionary.sense_relations.source_id=batch_source;
   END LOOP;
 END LOOP;
 END IF;
 FOR e IN SELECT value FROM jsonb_array_elements(b->'entries') LOOP
   entry := md5(jsonb_build_array('entry',origin,e->>'key')::text)::uuid;
   FOR s IN SELECT value FROM jsonb_array_elements(e->'senses') LOOP
     sense := md5(jsonb_build_array('sense',entry,s->>'key')::text)::uuid;
     FOR rel IN SELECT value FROM jsonb_array_elements(coalesce(s->'relations','[]')) LOOP
       target_entry := md5(jsonb_build_array('entry',coalesce(rel->>'targetSource',origin),rel->>'entryKey')::text)::uuid;
       target_sense := md5(jsonb_build_array('sense',target_entry,rel->>'senseKey')::text)::uuid;
       INSERT INTO dictionary.sense_relations VALUES(sense,target_sense,batch_source,rel->>'kind',rel->>'note')
       ON CONFLICT(from_sense_id,to_sense_id,kind,source_id) DO UPDATE SET note=excluded.note;
     END LOOP;
   END LOOP;
 END LOOP;
 UPDATE kotoba_import_input SET report=jsonb_build_object('status','imported','added',new_entries,'updated',changed_entries,'version',version);
 INSERT INTO dictionary.import_runs(id,source_id,version,sha256,summary)
 SELECT md5(jsonb_build_array(origin,i.checksum)::text)::uuid,batch_source,version,i.checksum,i.report FROM kotoba_import_input i;
END
$import$;
