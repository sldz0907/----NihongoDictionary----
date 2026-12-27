import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const hash = x => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
export const read = p => JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
export function atomic(p, data) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const fd=fs.openSync(p+'.tmp','w');
  let chunks=[],size=0;
  const write=text=>{chunks.push(text);size+=text.length;if(size>1024*1024){fs.writeSync(fd,chunks.join(''));chunks=[];size=0;}};
  try{
    if(p.endsWith('registry.json') && data.entries){
      write('{"entries":{');let first=true;
      for(const [key,value] of Object.entries(data.entries)){write((first?'':',')+JSON.stringify(key)+':'+JSON.stringify(value));first=false;}
      write('}}');
    }else if(Array.isArray(data)){
      write('[');data.forEach((value,i)=>write((i?',':'')+JSON.stringify(value)));write(']');
    }else write(JSON.stringify(data,null,2));
    write('\n');if(chunks.length)fs.writeSync(fd,chunks.join(''));fs.fsyncSync(fd);
  }finally{fs.closeSync(fd);}
  fs.renameSync(p+'.tmp',p);
}

const source = { code: 'jmdict', name: 'JMdict · EDRDG', url: 'https://www.edrdg.org/edrdg/licence.html', license: 'CC BY-SA 4.0', attribution: 'JMdict © EDRDG. JSON chuyển đổi bởi scriptin/jmdict-simplified. Bản nguồn và SHA256 được ghi trong manifest. Ví dụ trong bản JMdict examples có mã Tatoeba gốc; xem https://www.edrdg.org/wiki/index.php/Tanaka_Corpus và https://tatoeba.org/en/terms_of_use.' };
const viSource = { code: 'kotoba-vi', name: 'Kotoba — bản dịch biên tập', url: source.url, license: source.license, attribution: 'Bản dịch tiếng Việt theo từng nghĩa. Ví dụ tự soạn chưa được người duyệt xác nhận.' };
const translatedSource = { code: 'kotoba-translation', name: 'Kotoba — pipeline dịch', url: source.url, license: source.license, attribution: 'Dịch theo từng nghĩa có lưu dấu vân tay và trạng thái duyệt. Không gọi dịch trong lúc tra cứu.' };
const pos = { n:'Danh từ', 'n-adv':'Danh từ làm trạng ngữ', 'n-suf':'Danh từ hậu tố', v1:'Động từ nhóm 2', vt:'Ngoại động từ', vi:'Nội động từ', 'vs':'Danh từ / động từ suru', 'vs-i':'Động từ suru', 'adj-i':'Tính từ đuôi i', 'adj-na':'Tính từ đuôi na', adv:'Trạng từ', exp:'Cụm từ', int:'Thán từ', ctr:'Lượng từ', prt:'Trợ từ', pn:'Đại từ', pref:'Tiền tố', suf:'Hậu tố', cop:'Trợ động từ khẳng định' };
const list = x => [...new Set(x ?? [])].sort();
// Excludes array position. Changing content/restrictions produces a NEW identity.
export function semantic(s) {
  return { gloss:s.gloss, pos:list(s.partOfSpeech), kanji:list(s.appliesToKanji), kana:list(s.appliesToKana), field:list(s.field), misc:list(s.misc), dialect:list(s.dialect), info:list(s.info), languageSource:s.languageSource ?? [] };
}
export function build(input, directory, options = {}) {
  const jm = read(input);
  if (jm.version !== '3.6.2' || !Array.isArray(jm.words)) throw Error('Unsupported source. Review mapping before upgrading beyond JSON 3.6.2.');
  const sourceSha = crypto.createHash('sha256').update(fs.readFileSync(input)).digest('hex');
  const previousPath = path.join(directory, 'registry.json');
  const previous = fs.existsSync(previousPath) ? read(previousPath) : { entries:{} };
  const cachePath = path.join(directory, 'translations.json');
  const cache = fs.existsSync(cachePath) ? read(cachePath) : {};
  const curated = options.curated ? read(options.curated) : {entries:[]};
  const oldById = new Map(curated.entries.map(e => [e.key,e]));
  const wanted = options.ids && new Set(options.ids);
  const words = jm.words.filter(w => !wanted || wanted.has(w.id));
  const jobs = [], entries = [], warnings = [];
  const tags = a => (a ?? []).map(t => jm.tags[t] ?? t);
  for (const w of words) {
    const old = previous.entries[w.id] ?? oldById.get(w.id);
    const written = w.kanji.map(k=>k.text), readings = w.kana.map(k=>k.text);
    const forms = [...written.map(text=>({kind:'written',text})),...readings.map(text=>({kind:'reading',text}))];
    // Removed forms retained for old URLs/card selection; retired senses are not exposed.
    for (const f of old?.forms ?? []) if (!forms.some(n=>n.kind===f.kind && n.text===f.text)) forms.push(f);
    const e = {key:w.id,forms,pairs:w.kana.flatMap(k=>(k.appliesToKanji.includes('*') ? written : k.appliesToKanji).map(t=>[t,k.text])),senses:[]};
    if((old?.forms??[]).some(f=>!((f.kind==='written'?written:readings).includes(f.text)))) {e.active=false;warnings.push({entry:e.key,reason:'Removed source form: entry retained inactive pending review; old IDs preserved.'});}
    for(const written of e.forms.filter(f=>f.kind==='written')) if(!e.pairs.some(p=>p[0]===written.text)) warnings.push({entry:e.key,form:written.text,reason:'Source written form has no permitted reading; retained without inventing a pair.'});
    const occurrences = new Map();
    for (const [index,s] of w.sense.entries()) {
      const signature = hash(semantic(s));
      const occurrence = occurrences.get(signature) ?? 0;
      occurrences.set(signature, occurrence+1);
      const original = (old?.senses ?? []).find(x=>x.sourcePayload?.signature===signature && x.sourcePayload?.occurrence===occurrence);
      const curatedMatches = (oldById.get(w.id)?.senses ?? []).filter(x => JSON.stringify(x.glosses.filter(g=>g.lang==='en').map(g=>g.text)) === JSON.stringify(s.gloss.map(g=>g.text)));
      const uniqueUpstream = w.sense.filter(other=>JSON.stringify(other.gloss.map(g=>g.text))===JSON.stringify(s.gloss.map(g=>g.text))).length===1;
      let editorial = curatedMatches.length===1 && occurrence===0 && uniqueUpstream ? curatedMatches[0] : null;
      const context = { entry:w.id, written, readings, sense:semantic(s) };
      const fingerprint = hash(context);
      const priorEditorial = editorial && old?.senses.find(x=>x.key===editorial.key);
      if(priorEditorial?.sourcePayload?.fingerprint && priorEditorial.sourcePayload.fingerprint!==fingerprint) editorial=null;
      const key = original?.key ?? editorial?.key ?? `sense-${signature.slice(0,24)}-${occurrence}`;
      const jobKey = `${w.id}/${key}/${fingerprint}`;
      const translation = cache[jobKey];
      const usable = translation && ['translated','reviewed'].includes(translation.status) && translation.fingerprint===fingerprint;
      const glosses = s.gloss.map(g=>({lang:'en',text:g.text}));
      if (editorial) glosses.push(...editorial.glosses.filter(g=>g.lang==='vi'));
      else if (usable) glosses.push({lang:'vi',text:translation.text,source:'kotoba-translation',published:translation.status==='reviewed'});
      const payload = { signature, occurrence, fingerprint, upstreamIndex:index+1, raw:s, translationStatus:editorial ? 'editorial-unreviewed' : usable ? translation.status : 'missing', sourceVersion:jm.version, dictDate:jm.dictDate };
      e.senses.push({key,pos:(s.partOfSpeech??[]).map(t=>pos[t]??(t.startsWith('v5')?'Động từ nhóm 1':jm.tags[t]??t)),
        note:[...tags(s.field),...tags(s.misc),...tags(s.dialect),...(s.info??[])].join(' · ') || null,
        applicableForms:[...(s.appliesToKanji??[]).filter(t=>t!=='*').map(t=>['written',t]),...(s.appliesToKana??[]).filter(t=>t!=='*').map(t=>['reading',t])],
        sourcePayload:payload,glosses,examples:(s.examples??[]).flatMap(ex=>{
          const japanese=ex.sentences?.find(t=>t.lang==='jpn')?.text,english=ex.sentences?.find(t=>t.lang==='eng')?.text;
          return japanese ? [{key:`${ex.source?.type??'jmdict'}:${ex.source?.value??hash(ex)}`,japanese,english,reviewStatus:'source'}] : [];
        }),relations:[]});
      if (!editorial) jobs.push({key:jobKey,entry:w.id,sense:key,fingerprint,context,status:usable ? translation.status : 'pending'});
    }
    for (const s of old?.senses ?? []) if (!e.senses.some(n=>n.key===s.key)) e.senses.push({...s,active:false,relations:[]});
    for(const sense of e.senses) {
      if(sense.active===false) continue;
      const allows=(kind,text)=>!sense.applicableForms.some(f=>f[0]===kind) || sense.applicableForms.some(f=>f[0]===kind && f[1]===text);
      const possible=e.forms.filter(f=>f.kind==='reading').some(r=>allows('reading',r.text) && (e.pairs.some(p=>p[1]===r.text && allows('written',p[0])) || (!e.pairs.some(p=>p[1]===r.text) && !sense.applicableForms.some(f=>f[0]==='written'))));
      if(!possible){sense.active=false;sense.sourcePayload.validation='inconsistent-form-restrictions';warnings.push({entry:e.key,sense:sense.key,reason:'Source restrictions have no valid writing/reading combination; retained inactive for review.'});}
    }
    entries.push(e);
  }
  if(!wanted){const present=new Set(words.map(w=>w.id));for(const old of Object.values(previous.entries)) if(!present.has(old.key)){entries.push({...old,active:false,senses:old.senses.map(s=>({...s,active:false,relations:[]}))});warnings.push({entry:old.key,reason:'Removed upstream entry retained inactive for existing IDs.'});}}
  // Resolve xref/ant only when target entry and sense are unambiguous.
  const index = new Map();
  for (const e of entries) for(const f of e.forms) index.set(f.text,[...(index.get(f.text)??[]),e]);
  let resolved=0, unresolved=0;
  for (const e of entries) for (const s of e.senses.filter(s=>s.active!==false)) {
    for(const [kind,refs] of [['related',s.sourcePayload.raw.related],['antonym',s.sourcePayload.raw.antonym]]) for(const ref of refs??[]) {
      const terms=ref.filter(v=>typeof v==='string'), num=ref.find(v=>typeof v==='number');
      const targets=[...new Set(index.get(terms[0])??[])].filter(t=>terms.every(v=>t.forms.some(f=>f.text===v)));
      const active=targets.length===1 ? targets[0].senses.filter(t=>t.active!==false) : [];
      const target=num ? active.find(t=>t.sourcePayload.upstreamIndex===num) : active.length===1 ? active[0] : null;
      if(!target || (targets[0].key===e.key && target.key===s.key)) {unresolved++;continue;}
      s.relations.push({entryKey:targets[0].key,senseKey:target.key,kind,note:kind==='antonym'?'JMdict ant':'JMdict xref'});resolved++;
    }
    const edited = oldById.get(e.key)?.senses.find(x=>x.key===s.key);
    for(const r of edited?.relations??[]) if(entries.some(t=>t.key===r.entryKey && t.senses.some(x=>x.key===r.senseKey && x.active!==false))) s.relations.push({...r,kind:r.kind==="synonym"?"near":r.kind,note:r.kind==="synonym"?"Liên kết biên tập chưa được duyệt là đồng nghĩa. "+(r.note??""):r.note});
  }
  const base={source:'jmdict',sourceOnly:true,version:`${jm.dictDate}/${jm.version}/${sourceSha}`,sources:[source,...(options.curated?[viSource]:[]),...(Object.values(cache).some(t=>["translated","reviewed"].includes(t.status))?[translatedSource]:[])],kanji:[]};
  const files=[];
  for(let offset=0;offset<entries.length;offset+=500) {
    const number=String(offset/500+1).padStart(4,'0');
    const group=entries.slice(offset,offset+500);
    for(const phase of ['entries','relations']) {
      const name=`${phase}-${number}.json`;
      atomic(path.join(directory,name),{...base,relationsOnly:phase==='relations',entries:phase==='entries'?group.map(e=>({...e,senses:e.senses.map(s=>({...s,relations:[]}))})):group.map(e=>({key:e.key,senses:e.senses.map(s=>({key:s.key,relations:s.relations}))}))});
      files.push(name);
    }
  }
  for(const e of entries) previous.entries[e.key]=e;
  atomic(previousPath,previous);
  const activeJobs=new Set(entries.flatMap(e=>e.senses.filter(s=>s.active!==false).map(s=>`${e.key}/${s.key}`)));
  atomic(path.join(directory,'jobs.json'),jobs.filter(j=>activeJobs.has(`${j.entry}/${j.sense}`)));
  const manifest={source:path.basename(input),version:jm.version,dictDate:jm.dictDate,commonOnly:jm.commonOnly,sha256:sourceSha,entries:entries.length,senses:entries.flatMap(e=>e.senses).filter(s=>s.active!==false).length,translated:entries.flatMap(e=>e.senses).filter(s=>s.active!==false && s.glosses.some(g=>g.lang==='vi')).length,resolved,unresolved,examples:entries.flatMap(e=>e.senses).filter(s=>s.active!==false).reduce((n,s)=>n+s.examples.length,0),hasUpstreamExamples:jm.words.some(w=>w.sense.some(s=>s.examples?.length)),files:files.sort(),fileChecksums:Object.fromEntries(files.map(name=>[name,crypto.createHash("sha256").update(fs.readFileSync(path.join(directory,name))).digest("hex")])),warnings};
  atomic(path.join(directory,'manifest.json'),manifest);
  return manifest;
}

// Offline provider is deliberate: no paid service is invoked without provider/cost approval.
// Supply human translations by job key. Fixture mode NEVER publishes its text.
export function translate(directory,{limit=10,providerFile,fixture=false,failAt=-1}={}) {
  if(!Number.isInteger(limit)||limit<1) throw Error('Positive --limit required');
  const jobs=read(path.join(directory,'jobs.json'));
  const p=path.join(directory,'translations.json');
  const cache=fs.existsSync(p)?read(p):{};
  const provider=providerFile?read(providerFile):{};
  if(!providerFile&&!fixture) throw Error('No translation provider configured. Supply --provider-file or --fixture for offline testing.');
  let processed=0;
  for(const job of jobs) {
    if(cache[job.key] && ['translated','reviewed',...(fixture?['fixture']:[])].includes(cache[job.key].status)) continue;
    if(processed>=limit) break;
    if(processed===failAt) {atomic(p,cache);throw Error('Simulated provider interruption; rerun to resume.');}
    const value=provider[job.key];
    if(!fixture && (!value || typeof value.text!=='string' || !value.text.trim())) continue;
    cache[job.key]={fingerprint:job.fingerprint,text:fixture?`[DỮ LIỆU KIỂM THỬ] ${job.context.sense.gloss.map(g=>g.text).join('; ')}`:value.text.trim(),status:fixture?'fixture':value.reviewed===true?'reviewed':'translated',provider:fixture?'offline-fixture':'manual-file',updatedAt:new Date().toISOString()};
    atomic(p,cache);processed++;
  }
  return {processed,totalCached:Object.keys(cache).length,fixture};
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const [command,input,output,...args]=process.argv.slice(2);
  const option=(flag, fallback)=>{const i=args.indexOf(flag);return i<0?fallback:args[i+1];};
  if(command==='build') console.log(build(input,output,{ids:option('--ids')?.split(',')}));
  else if(command==='translate') {
    const flags=process.argv.slice(4);const val=(f,d)=>flags.includes(f)?flags[flags.indexOf(f)+1]:d;
    console.log(translate(input,{limit:Number(val('--limit',10)),providerFile:val('--provider-file'),fixture:flags.includes('--fixture'),failAt:Number(val('--fail-at',-1))}));
  } else throw Error('Usage: node backend/data/corpus/dictionary-pipeline.mjs build <jmdict.json> <output> [--ids id,id] | translate <output> --limit 10 [--provider-file file | --fixture]');
}
