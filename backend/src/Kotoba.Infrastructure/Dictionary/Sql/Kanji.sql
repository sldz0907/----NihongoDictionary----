SELECT jsonb_build_object('character',k.character,'hanViet',k.han_viet,
 'meaningsVi',k.meanings_vi,'meaningsEn',k.meanings_en,'onReadings',k.on_readings,
 'kunReadings',k.kun_readings,'strokeCount',k.stroke_count,
 'source',jsonb_build_object('name',src.name,'url',src.url,'licenseLabel',src.license_label,'attribution',src.attribution),
 'words',COALESCE((SELECT jsonb_agg(jsonb_build_object('entryId',entry_id,'headword',text,'reading',reading) ORDER BY canonical DESC, char_length(text),text) FROM (
   SELECT DISTINCT f.entry_id,f.text,src.code='jmdict' AS canonical,char_length(f.text) AS length,
   (SELECT r.text FROM dictionary.form_readings p JOIN dictionary.entry_forms r ON r.id=p.reading_form_id WHERE p.written_form_id=f.id ORDER BY r.display_order,r.id LIMIT 1) AS reading
   FROM dictionary.form_kanji fk JOIN dictionary.entry_forms f ON f.id=fk.form_id
   JOIN dictionary.entries e ON e.id=f.entry_id JOIN dictionary.sources src ON src.id=e.source_id
   WHERE fk.character=k.character AND e.is_active
   AND EXISTS(SELECT 1 FROM dictionary.published_senses s WHERE s.entry_id=f.entry_id)
   ORDER BY canonical DESC,length,f.text,f.entry_id LIMIT 20
 ) w),'[]'))::text
FROM dictionary.kanji k JOIN dictionary.sources src ON src.id=k.source_id
WHERE k.character=@character;
