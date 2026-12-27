WITH query_spelling AS (
 SELECT btrim(regexp_replace(lower(normalize(@original, NFC) COLLATE pg_catalog."und-x-icu"), '[^[:alnum:]]+', ' ', 'g')) AS spelling
), vietnamese_query AS (
 SELECT btrim(regexp_replace(@key COLLATE pg_catalog."und-x-icu", '[^[:alnum:]]+', ' ', 'g')) AS folded, spelling
 FROM query_spelling WHERE @direction='vi-ja'
), vietnamese_matches AS (
 SELECT s.entry_id,s.id AS sense_id,s.display_order,
  CASE WHEN term.words=q.spelling THEN 0
       WHEN starts_with(term.words,q.spelling || ' ') THEN 1
       WHEN hit.whole_phrase THEN 2
       WHEN starts_with(term.words,q.spelling) THEN 3
       ELSE 4 END AS rank,
  0 AS form_length
 FROM vietnamese_query q
 JOIN dictionary.sense_glosses g ON g.lang='vi' AND g.is_published
  AND strpos(g.lookup_key,split_part(q.folded,' ',1))>0
 JOIN dictionary.published_senses s ON s.id=g.sense_id
 -- An unaccented query uses the folded gloss; preserve spelling for accented queries.
 CROSS JOIN LATERAL regexp_split_to_table(
  CASE WHEN q.spelling=q.folded THEN g.lookup_key ELSE normalize(g.text,NFC) END,
  '[;；]|(?:^|[[:space:]])[0-9]+[.][[:space:]]+'
 ) AS definition(text)
 CROSS JOIN LATERAL (SELECT btrim(regexp_replace(
  lower(definition.text COLLATE pg_catalog."und-x-icu"), '[^[:alnum:]]+', ' ', 'g'
 )) AS words) AS term
 CROSS JOIN LATERAL (SELECT strpos(' ' || term.words || ' ', ' ' || q.spelling || ' ')>0 AS whole_phrase) AS hit
 WHERE q.spelling<>'' AND (
  hit.whole_phrase OR (@suggest AND char_length(q.spelling)>=2
  AND strpos(' ' || term.words, ' ' || q.spelling)>0)
 )
), han_viet_matches AS (
 -- Match Sino-Vietnamese compound readings (e.g. "thanh khiết" / "thanh khiet" -> 清潔)
 SELECT e.id AS entry_id, s.id AS sense_id, s.display_order,
  CASE WHEN hv.variant = q.folded THEN 0
       WHEN starts_with(hv.variant, q.folded || ' ') OR (@suggest AND char_length(q.folded) >= 2 AND starts_with(hv.variant, q.folded)) THEN 1
       ELSE 2 END AS rank,
  char_length(hv.variant) AS form_length
 FROM vietnamese_query q
 JOIN dictionary.entries e ON e.is_active AND e.han_viet_lookup IS NOT NULL
  AND strpos(e.han_viet_lookup, q.folded) > 0
 JOIN dictionary.published_senses s ON s.entry_id = e.id
 CROSS JOIN LATERAL regexp_split_to_table(e.han_viet_lookup, '\|') AS hv(variant)
 WHERE q.folded <> '' AND char_length(q.folded) >= 2
  AND (
    hv.variant = q.folded
    OR starts_with(hv.variant, q.folded || ' ')
    OR (@suggest AND starts_with(hv.variant, q.folded))
    OR strpos(' ' || hv.variant || ' ', ' ' || q.folded || ' ') > 0
  )
), vietnamese_fuzzy AS (
 -- Tightened pg_trgm fallback tier ONLY when neither gloss nor Han-Viet matches exist
 SELECT s.entry_id, s.id AS sense_id, s.display_order, 5 AS rank, 0 AS form_length
 FROM (
  SELECT s.entry_id, s.id, s.display_order, similarity(g.lookup_key, q.folded) AS sim
  FROM vietnamese_query q
  JOIN dictionary.sense_glosses g ON g.lang='vi' AND g.is_published
   AND octet_length(g.lookup_key) <= 2048
   AND g.lookup_key % q.folded
  JOIN dictionary.published_senses s ON s.id=g.sense_id
  WHERE q.folded <> '' AND char_length(q.folded) >= 3
   AND NOT EXISTS (SELECT 1 FROM vietnamese_matches)
   AND NOT EXISTS (SELECT 1 FROM han_viet_matches)
   AND similarity(g.lookup_key, q.folded) >= CASE WHEN @suggest THEN 0.55 ELSE 0.48 END
  ORDER BY sim DESC, s.entry_id
  LIMIT 20
 ) s
), matched_forms AS (
 SELECT f.id,f.entry_id,f.kind,
  CASE WHEN f.lookup_key=@key THEN 0 WHEN starts_with(f.lookup_key,@key) THEN 1 ELSE 2 END AS rank,
  char_length(f.lookup_key) AS form_length
 FROM dictionary.entry_forms f
 WHERE @direction='ja-vi'
 AND CASE WHEN @suggest THEN starts_with(f.lookup_key,@key) ELSE strpos(f.lookup_key,@key)>0 END
 AND (cardinality(@prefixes)=0 OR EXISTS (
  SELECT 1 FROM unnest(@prefixes) AS candidate(prefix) WHERE starts_with(f.lookup_key,candidate.prefix)
 ))
 UNION ALL
 -- Curated Vietnamese spellings can point directly to a written form.
 SELECT f.id,f.entry_id,f.kind,0,0
 FROM query_spelling q
 JOIN (VALUES ('vô lý','無理'),('vô lí','無理'),('vo ly','無理'),('vo li','無理')) AS alias(spelling,lookup_key)
  ON alias.spelling=q.spelling
 JOIN dictionary.entry_forms f ON f.kind='written' AND f.lookup_key=alias.lookup_key
), japanese_fuzzy AS (
 SELECT f.id, f.entry_id, f.kind, 3 AS rank, char_length(f.lookup_key) AS form_length
 FROM dictionary.entry_forms f
 WHERE @direction='ja-vi' AND NOT @suggest AND char_length(@key) >= 2
  AND f.lookup_key % @key
  AND NOT EXISTS (SELECT 1 FROM matched_forms)
  AND similarity(f.lookup_key, @key) >= 0.35
), matches AS (
 SELECT f.entry_id,s.id AS sense_id,s.display_order,f.rank,f.form_length
 FROM (SELECT * FROM matched_forms UNION ALL SELECT * FROM japanese_fuzzy) f
 JOIN dictionary.published_senses s ON s.entry_id=f.entry_id
 WHERE (NOT EXISTS (
   SELECT 1 FROM dictionary.sense_forms sf JOIN dictionary.entry_forms x ON x.id=sf.form_id
   WHERE sf.sense_id=s.id AND x.kind=f.kind
 ) OR EXISTS (SELECT 1 FROM dictionary.sense_forms sf WHERE sf.sense_id=s.id AND sf.form_id=f.id))
 UNION ALL
 SELECT entry_id,sense_id,display_order,rank,form_length FROM vietnamese_matches
 UNION ALL
 SELECT entry_id,sense_id,display_order,rank,form_length FROM han_viet_matches
 UNION ALL
 SELECT entry_id,sense_id,display_order,rank,form_length FROM vietnamese_fuzzy
), by_sense AS (
 SELECT DISTINCT ON (entry_id,sense_id) entry_id,sense_id,display_order,rank,form_length
 FROM matches ORDER BY entry_id,sense_id,rank,form_length
), ranked AS (
 SELECT entry_id,min(rank) AS rank,
 (array_agg(form_length ORDER BY rank,form_length))[1] AS form_length,
 array_agg(sense_id ORDER BY rank,display_order,sense_id) AS senses
 FROM by_sense GROUP BY entry_id
), relevant AS (
 SELECT r.*,
  e.han_viet_display,
  -- An example is a useful signal when JMdict has several words with the same match type.
  CASE WHEN @direction='ja-vi' THEN EXISTS (
   SELECT 1 FROM dictionary.sense_examples ex WHERE ex.sense_id=ANY(r.senses) AND ex.source_id=e.source_id
  ) ELSE false END AS has_example,
  CASE WHEN @direction='ja-vi' THEN e.external_key COLLATE "C" END AS source_order
 FROM ranked r JOIN dictionary.entries e ON e.id=r.entry_id
), page AS (
 SELECT * FROM relevant ORDER BY rank,has_example DESC,form_length,source_order,entry_id
 LIMIT @size OFFSET @offset
), results AS (
 SELECT p.rank,p.has_example,p.form_length,p.source_order,p.entry_id,jsonb_build_object(
  'entryId',p.entry_id,
  'headword',choice.headword,
  'reading',choice.reading,
  'hanViet',p.han_viet_display,
  'summaryVi',(SELECT string_agg(gloss.text,'; ' ORDER BY gloss.display_order,gloss.id)
               FROM dictionary.sense_glosses gloss WHERE gloss.sense_id=p.senses[1] AND gloss.lang='vi' AND gloss.is_published),
  'summaryEn',(SELECT string_agg(gloss.text,'; ' ORDER BY gloss.display_order,gloss.id) FROM dictionary.sense_glosses gloss WHERE gloss.sense_id=p.senses[1] AND gloss.lang='en'),
  'matchedSenseIds',p.senses
 ) AS item
 FROM page p
 CROSS JOIN LATERAL (
   SELECT COALESCE(w.text,r.text) AS headword,r.text AS reading
   FROM dictionary.entry_forms r
   LEFT JOIN dictionary.form_readings pair ON pair.entry_id=r.entry_id AND pair.reading_form_id=r.id
   LEFT JOIN dictionary.entry_forms w ON w.id=pair.written_form_id
   WHERE r.entry_id=p.entry_id AND r.kind='reading'
   AND (NOT EXISTS (SELECT 1 FROM dictionary.sense_forms sf JOIN dictionary.entry_forms x ON x.id=sf.form_id
          WHERE sf.sense_id=p.senses[1] AND x.kind='reading')
       OR EXISTS (SELECT 1 FROM dictionary.sense_forms sf WHERE sf.sense_id=p.senses[1] AND sf.form_id=r.id))
   AND (NOT EXISTS (SELECT 1 FROM dictionary.sense_forms sf JOIN dictionary.entry_forms x ON x.id=sf.form_id
          WHERE sf.sense_id=p.senses[1] AND x.kind='written')
       OR EXISTS (SELECT 1 FROM dictionary.sense_forms sf WHERE sf.sense_id=p.senses[1] AND sf.form_id=w.id))
   ORDER BY (
     SELECT min(CASE WHEN form.lookup_key=@key THEN 0 WHEN starts_with(form.lookup_key,@key) THEN 1
                     WHEN strpos(form.lookup_key,@key)>0 THEN 2 ELSE 3 END)
     FROM (VALUES (w.lookup_key),(r.lookup_key)) AS form(lookup_key)
     WHERE @direction='ja-vi' AND (cardinality(@prefixes)=0 OR EXISTS (
      SELECT 1 FROM unnest(@prefixes) AS candidate(prefix) WHERE starts_with(form.lookup_key,candidate.prefix)
     ))
    ),
    CASE WHEN @direction='ja-vi' AND (w.text=normalize(@original,NFKC) OR r.text=normalize(@original,NFKC)) THEN 0 ELSE 1 END,
            w.display_order NULLS LAST,r.display_order,w.id,r.id
   LIMIT 1
 ) choice
)
SELECT jsonb_build_object('items',COALESCE(jsonb_agg(item ORDER BY rank,has_example DESC,form_length,source_order,entry_id),'[]'::jsonb),
 'page',@page,'pageSize',@size,'total',(SELECT count(*) FROM ranked))::text FROM results;
