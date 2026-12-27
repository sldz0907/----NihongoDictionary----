import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const columns = ['entry_key', 'sense_key', 'fingerprint', 'vi_text', 'status', 'model'];
const reviewColumns = ['muc_tu', 'cach_doc', 'thu_tu_nghia', 'tu_loai', 'nhom_nghia', 'nghia_anh', 'can_ra'];
const translationSource = 'kotoba-translation';

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let closedQuote = false;
  function endCell() {
    row.push(cell);
    cell = '';
    closedQuote = false;
  }
  function endRow() {
    endCell();
    if (row.length > 1 || row[0] !== '') rows.push(row);
    row = [];
  }
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
        closedQuote = true;
      } else {
        cell += char;
      }
      continue;
    }
    if (char === ',') endCell();
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      endRow();
    } else {
      if (closedQuote) throw Error(`Unexpected text after quotation mark in CSV record ${rows.length + 1}.`);
      if (char === '"') {
        if (cell !== '') throw Error(`Unescaped quotation mark in CSV record ${rows.length + 1}.`);
        quoted = true;
      } else {
        cell += char;
      }
    }
  }
  if (quoted) throw Error('Unterminated quoted CSV field.');
  if (row.length || cell || closedQuote) endRow();
  return rows;
}

// Matches Kotoba.Core.Dictionary.LookupText.Vietnamese for Vietnamese text.
export function vietnameseLookup(text) {
  return text.normalize('NFD').replace(/[\p{Mn}\p{Mc}]/gu, '')
    .toLowerCase().replaceAll('đ', 'd').trim().replace(/\s+/gu, ' ');
}

export function parsePilotCsv(text) {
  const [header, ...rows] = parseCsv(text.replace(/^\uFEFF/u, ''));
  const allowedHeaders = new Set([...columns, ...reviewColumns]);
  if (!header || header.some(name => !allowedHeaders.has(name)) || new Set(header).size !== header.length ||
    !columns.every(name => header.includes(name))) {
    throw Error(`CSV needs these columns exactly once: ${columns.join(',')}. Optional review columns: ${reviewColumns.join(',')}.`);
  }
  const requiredIndexes = columns.map(name => header.indexOf(name));
  if (!rows.length || rows.length > 30000) throw Error('Expected between 1 and 30,000 translation records.');
  const seen = new Set();
  return rows.map((row, index) => {
    const [entry_key, sense_key, fingerprint, translation, status, rawModel] = requiredIndexes.map(i => row[i]);
    const vi_text = translation?.normalize('NFC').trim();
    const model = rawModel?.trim();
    if (row.length !== header.length || !/^\d{1,16}$/u.test(entry_key) ||
      !/^[a-zA-Z0-9._-]{1,200}$/u.test(sense_key) || !/^[a-f0-9]{64}$/u.test(fingerprint) ||
      !vi_text || vi_text.length > 4000 || /\p{Cc}/u.test(vi_text) || !vietnameseLookup(vi_text) ||
      !['draft', 'reviewed'].includes(status) || !model || model.length > 255 || /\p{Cc}/u.test(model)) {
      throw Error(`Invalid translation fields in CSV record ${index + 2}.`);
    }
    const key = `${entry_key}/${sense_key}`;
    if (seen.has(key)) throw Error(`Duplicate JMdict sense in CSV record ${index + 2}.`);
    seen.add(key);
    return { entry_key, sense_key, fingerprint, vi_text, status, model, lookup_key: vietnameseLookup(vi_text) };
  });
}

export function pilotSql(rows, mode = 'validate') {
  if (!['validate', 'apply', 'publish-reviewed'].includes(mode)) throw Error('Unknown import mode.');
  const publish = mode === 'publish-reviewed';
  if (publish && rows.some(row => row.status !== 'reviewed')) throw Error('Remove unreviewed records before generating publication SQL.');
  const apply = mode === 'apply' || publish;
  // COPY receives only base64 lines. The psql terminator and SQL are literal constants.
  const data = rows.map(row => Buffer.from(JSON.stringify(row), 'utf8').toString('base64')).join('\n');
  const sourceId = `md5('source:${translationSource}')::uuid`;
  return String.raw`
BEGIN;
SET LOCAL lock_timeout = '15s';
SET LOCAL statement_timeout = '2min';
DO $$ BEGIN PERFORM pg_advisory_xact_lock(hashtextextended('kotoba:import', 0)); END $$;

CREATE TEMP TABLE pilot_vi_wire(payload text NOT NULL) ON COMMIT DROP;
COPY pilot_vi_wire(payload) FROM STDIN;
${data}
\.

CREATE TEMP TABLE pilot_vi_stage ON COMMIT DROP AS
SELECT row_data.*
FROM pilot_vi_wire AS wire
CROSS JOIN LATERAL jsonb_to_record(convert_from(decode(wire.payload, 'base64'), 'UTF8')::jsonb)
  AS row_data(entry_key text, sense_key text, fingerprint text, vi_text text, status text, model text, lookup_key text);

CREATE TEMP TABLE pilot_vi_match ON COMMIT DROP AS
SELECT stage.*, sense.id AS sense_id
FROM pilot_vi_stage AS stage
JOIN dictionary.sources AS source ON source.code = 'jmdict'
JOIN dictionary.entries AS entry ON entry.source_id = source.id AND entry.external_key = stage.entry_key AND entry.is_active
JOIN dictionary.entry_senses AS sense ON sense.entry_id = entry.id AND sense.stable_key = stage.sense_key AND sense.is_active
   AND sense.source_payload->>'fingerprint' = stage.fingerprint;

DO $$
DECLARE missing integer;
BEGIN
  SELECT count(*) INTO missing FROM pilot_vi_stage AS stage
  WHERE NOT EXISTS (SELECT 1 FROM pilot_vi_match AS match
                    WHERE match.entry_key = stage.entry_key AND match.sense_key = stage.sense_key);
  IF missing <> 0 THEN
    RAISE EXCEPTION '% CSV records have no active JMdict sense with the same fingerprint. Import canceled.', missing;
  END IF;
END $$;

CREATE TEMP TABLE pilot_vi_decision ON COMMIT DROP AS
SELECT match.*,
 CASE WHEN EXISTS (
   SELECT 1 FROM dictionary.sense_glosses AS gloss WHERE gloss.sense_id = match.sense_id AND gloss.lang = 'vi'
     AND (gloss.is_published OR gloss.source_id <> ${sourceId})
 ) THEN 'existing-translation'
 WHEN ${publish ? 'false' : 'true'} AND EXISTS (
   SELECT 1 FROM dictionary.sense_glosses AS gloss WHERE gloss.sense_id = match.sense_id AND gloss.lang = 'vi'
     AND gloss.source_id = ${sourceId}
 ) THEN 'existing-draft'
 ELSE 'ready' END AS decision
FROM pilot_vi_match AS match;

${apply ? `
INSERT INTO dictionary.sources (id, code, name, url, license_label, attribution)
SELECT ${sourceId}, '${translationSource}', 'Kotoba — bản dịch JMdict',
  'https://www.edrdg.org/edrdg/licence.html', 'CC BY-SA 4.0',
  'Bản dịch nghĩa JMdict (© EDRDG). Mô hình và trạng thái rà soát được ghi trong hồ sơ lô dịch.'
WHERE EXISTS (SELECT 1 FROM pilot_vi_decision WHERE decision = 'ready')
ON CONFLICT(code) DO NOTHING;

${publish ? `
DELETE FROM dictionary.sense_glosses AS draft
USING pilot_vi_decision AS chosen
WHERE chosen.decision = 'ready' AND draft.sense_id = chosen.sense_id
  AND draft.lang = 'vi' AND draft.source_id = ${sourceId} AND NOT draft.is_published;
` : ''}

CREATE TEMP TABLE pilot_vi_written ON COMMIT DROP AS
WITH inserted AS (
  INSERT INTO dictionary.sense_glosses (id, sense_id, source_id, lang, text, lookup_key, display_order, is_published)
  SELECT md5(jsonb_build_array('gloss', sense_id, ${sourceId}, 'vi', vi_text)::text)::uuid,
    sense_id, ${sourceId}, 'vi', vi_text, lookup_key, 0, ${publish}
  FROM pilot_vi_decision WHERE decision = 'ready'
  ON CONFLICT DO NOTHING
  RETURNING sense_id
)
SELECT sense_id FROM inserted;

DO $$ BEGIN
  IF (SELECT count(*) FROM pilot_vi_written) <> (SELECT count(*) FROM pilot_vi_decision WHERE decision = 'ready') THEN
    RAISE EXCEPTION 'Vi translation write count differs from plan. Import canceled.';
  END IF;
END $$;

${publish ? `
UPDATE dictionary.entry_senses AS sense
SET source_payload = jsonb_set(sense.source_payload, '{translationStatus}', '"reviewed"'::jsonb, true)
FROM pilot_vi_written AS written
WHERE sense.id = written.sense_id;
` : ''}
` : ''}

SELECT jsonb_build_object(
  'mode', '${mode}',
  'matchedEntries', count(DISTINCT entry_key),
  'matchedSenses', count(*),
  'ready', count(*) FILTER (WHERE decision = 'ready'),
  'existingDraft', count(*) FILTER (WHERE decision = 'existing-draft'),
  'existingTranslation', count(*) FILTER (WHERE decision = 'existing-translation'),
  'written', ${apply ? '(SELECT count(*) FROM pilot_vi_written)' : '0'},
  'models', jsonb_agg(DISTINCT model)
) FROM pilot_vi_decision;
${apply ? 'COMMIT;' : 'ROLLBACK;'}
`;
}

export function runPilot(csv, { mode = 'validate', psql = process.env.KOTOBA_PSQL || 'psql', env = process.env } = {}) {
  if (!['validate', 'apply', 'publish-reviewed'].includes(mode)) throw Error('Unknown import mode.');
  if (!env.PGDATABASE) throw Error('Set PGDATABASE explicitly before running this importer.');
  if (fs.statSync(csv).size > 32 * 1024 * 1024) throw Error('CSV exceeds the 32 MiB size limit.');
  const rows = parsePilotCsv(new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(csv)));
  const selected = mode === 'publish-reviewed' ? rows.filter(row => row.status === 'reviewed') : rows;
  if (!selected.length) throw Error('Publication requires at least one explicitly reviewed row.');

  const result = spawnSync(psql, ['-X', '-w', '-qAt', '-v', 'ON_ERROR_STOP=1', '-f', '-'], {
    input: pilotSql(selected, mode),
    encoding: 'utf8',
    env: { ...env, PGCLIENTENCODING: 'UTF8', PGCONNECT_TIMEOUT: env.PGCONNECT_TIMEOUT || '10' },
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(result.stderr.trim() || `psql failed with status ${result.status}.`);
  const summary = JSON.parse(result.stdout.trim());
  return { ...summary, skippedUnreviewed: rows.length - selected.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [, , csv, flag, ...unused] = process.argv;
    const mode = { '--apply': 'apply', '--publish-reviewed': 'publish-reviewed' }[flag];
    if (!csv || (flag && !mode) || unused.length) {
      throw Error('Usage: node backend/data/translations/pilot-vi-db.mjs <translations.csv> [--apply | --publish-reviewed]');
    }
    console.log(JSON.stringify(runPilot(csv, { mode }), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
