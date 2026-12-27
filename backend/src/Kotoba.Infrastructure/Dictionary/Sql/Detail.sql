WITH senses AS (
 SELECT * FROM dictionary.published_senses WHERE entry_id=@id
), forms AS (
 SELECT * FROM dictionary.entry_forms WHERE entry_id=@id
), related AS (
 SELECT r.*, target.entry_id, head.text AS headword
 FROM dictionary.sense_relations r
 JOIN senses s ON s.id=r.from_sense_id
 JOIN dictionary.published_senses target ON target.id=r.to_sense_id
 CROSS JOIN LATERAL (
  SELECT f.text FROM dictionary.entry_forms f WHERE f.entry_id=target.entry_id
   AND (NOT EXISTS (SELECT 1 FROM dictionary.sense_forms sf JOIN dictionary.entry_forms x ON x.id=sf.form_id
          WHERE sf.sense_id=target.id AND x.kind=f.kind)
        OR EXISTS (SELECT 1 FROM dictionary.sense_forms sf WHERE sf.sense_id=target.id AND sf.form_id=f.id))
   ORDER BY (f.kind='written') DESC,f.display_order,f.id LIMIT 1
 ) head
), characters AS (
 SELECT fk.form_id,fk.position,k.* FROM dictionary.form_kanji fk JOIN forms f ON f.id=fk.form_id
 JOIN dictionary.kanji k ON k.character=fk.character
), used_sources AS (
 SELECT source_id FROM dictionary.entries WHERE id=@id
 UNION SELECT g.source_id FROM dictionary.sense_glosses g JOIN senses s ON s.id=g.sense_id WHERE g.lang='vi' AND g.is_published
 UNION SELECT ex.source_id FROM dictionary.sense_examples ex JOIN senses s ON s.id=ex.sense_id
 UNION SELECT source_id FROM related UNION SELECT source_id FROM characters
)
SELECT jsonb_build_object(
 'entryId',e.id,
 'forms',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'kind',kind,'text',text) ORDER BY display_order,id) FROM forms),'[]'),
 'formReadings',COALESCE((SELECT jsonb_agg(jsonb_build_object('writtenFormId',written_form_id,'readingFormId',reading_form_id)
  ORDER BY written_form_id,reading_form_id) FROM dictionary.form_readings WHERE entry_id=e.id),'[]'),
 'senses',COALESCE((SELECT jsonb_agg(jsonb_build_object(
  'id',s.id,'partOfSpeech',s.part_of_speech,'note',s.note,
  'applicableFormIds',COALESCE((SELECT jsonb_agg(form_id ORDER BY form_id) FROM dictionary.sense_forms WHERE sense_id=s.id),'[]'),
  'glossesVi',COALESCE((SELECT jsonb_agg(jsonb_build_object('text',g.text,'sourceId',g.source_id) ORDER BY g.display_order,g.id)
    FROM dictionary.sense_glosses g WHERE g.sense_id=s.id AND g.lang='vi' AND g.is_published),'[]'),
  'glossesEn',COALESCE((SELECT jsonb_agg(jsonb_build_object('text',g.text,'sourceId',g.source_id) ORDER BY g.display_order) FROM dictionary.sense_glosses g WHERE g.sense_id=s.id AND g.lang='en'),'[]'),
  'metadata',(SELECT source_payload FROM dictionary.entry_senses WHERE id=s.id),
  'examples',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',ex.id,'japanese',ex.japanese,'vietnamese',ex.vietnamese,'sourceId',ex.source_id,'english',ex.english,'reviewStatus',ex.review_status)
    ORDER BY ex.external_key,ex.id) FROM dictionary.sense_examples ex WHERE ex.sense_id=s.id),'[]'),
  'relations',COALESCE((SELECT jsonb_agg(jsonb_build_object('entryId',r.entry_id,'senseId',r.to_sense_id,'headword',r.headword,
    'kind',r.kind,'note',r.note,'sourceId',r.source_id) ORDER BY r.headword,r.to_sense_id,r.source_id) FROM related r WHERE r.from_sense_id=s.id),'[]')
 ) ORDER BY s.display_order,s.id) FROM senses s),'[]'),
 'kanji',COALESCE((SELECT jsonb_agg(jsonb_build_object('formId',k.form_id,'position',k.position,'character',k.character,
    'hanViet',k.han_viet,'meaningsVi',k.meanings_vi,'onReadings',k.on_readings,'kunReadings',k.kun_readings,
    'strokeCount',k.stroke_count,'sourceId',k.source_id) ORDER BY k.form_id,k.position) FROM characters k),'[]'),
 'sources',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'url',s.url,'licenseLabel',s.license_label,
    'attribution',s.attribution) ORDER BY s.code) FROM dictionary.sources s JOIN used_sources us ON us.source_id=s.id),'[]')
)::text FROM dictionary.entries e WHERE e.id=@id AND EXISTS (SELECT 1 FROM senses);
