SELECT src.code, count(*) AS entries FROM dictionary.entries e JOIN dictionary.sources src ON src.id=e.source_id WHERE e.is_active GROUP BY src.code ORDER BY src.code;
SELECT count(*) AS active_jmdict_senses,
 count(*) FILTER(WHERE EXISTS(SELECT 1 FROM dictionary.sense_glosses g WHERE g.sense_id=s.id AND g.lang='vi' AND g.is_published)) AS senses_with_vi,
 count(*) FILTER(WHERE EXISTS(SELECT 1 FROM dictionary.sense_examples x WHERE x.sense_id=s.id)) AS senses_with_examples
FROM dictionary.entry_senses s JOIN dictionary.entries e ON e.id=s.entry_id JOIN dictionary.sources src ON src.id=e.source_id WHERE s.is_active AND e.is_active AND src.code='jmdict';
SELECT r.kind,count(*) FROM dictionary.sense_relations r JOIN dictionary.entry_senses s ON s.id=r.from_sense_id JOIN dictionary.entries e ON e.id=s.entry_id JOIN dictionary.sources src ON src.id=e.source_id WHERE src.code='jmdict' AND s.is_active GROUP BY r.kind ORDER BY r.kind;
SELECT count(*) AS kanji,count(*) FILTER(WHERE nullif(han_viet,'') IS NOT NULL) AS with_han_viet,count(*) FILTER(WHERE cardinality(meanings_vi)>0) AS with_vi_meanings,count(*) FILTER(WHERE cardinality(meanings_en)>0) AS with_en_meanings FROM dictionary.kanji;
SELECT count(*) AS duplicate_entry_keys FROM (SELECT source_id,external_key FROM dictionary.entries GROUP BY source_id,external_key HAVING count(*)>1) q;
