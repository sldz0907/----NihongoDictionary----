import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {build,translate,read,atomic} from '../corpus/dictionary-pipeline.mjs';

test('resume, reviewed translations, reorder, changed source, restrictions, kana-only and relations',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'kotoba-pipeline-'));
  try {
    const s=gloss=>({partOfSpeech:['n'],appliesToKanji:['*'],appliesToKana:['*'],gloss:[{lang:'eng',text:gloss}],related:[],antonym:[]});
    const jm={version:'3.6.2',dictDate:'2026-11-09',tags:{},commonOnly:true,words:[
      {id:'1',kanji:[{text:'日本'}],kana:[{text:'にほん',appliesToKanji:['*']}],sense:[s('Japan'),s('Nippon')]},
      {id:'2',kanji:[],kana:[{text:'ありがとう',appliesToKanji:['*']}],sense:[s('thanks')]}
    ]};
    jm.words[0].sense[0].antonym=[['ありがとう']];
    const input=path.join(root,'source.json'),dir=path.join(root,'out'),curated=path.join(root,'curated.json');
    atomic(input,jm);atomic(curated,{entries:[]});
    const first=build(input,dir,{curated}); assert.equal(first.senses,3);assert.equal(first.resolved,1);
    const jobs=read(path.join(dir,'jobs.json'));const key=jobs[0].key;
    assert.throws(()=>translate(dir,{fixture:true,limit:3,failAt:1}),/interruption/);
    assert.equal(Object.keys(read(path.join(dir,'translations.json'))).length,1);
    assert.equal(translate(dir,{fixture:true,limit:3}).processed,2);
    assert.equal(build(input,dir,{curated}).translated,0,'fixture must never be published');
    const cache=read(path.join(dir,'translations.json'));
    cache[key]={...cache[key],status:'translated',text:'Nhật Bản'};atomic(path.join(dir,'translations.json'),cache);
    build(input,dir,{curated});
    const draft=read(path.join(dir,'entries-0001.json')).entries[0].senses[0].glosses.find(g=>g.lang==='vi');
    assert.equal(draft.published,false,'machine drafts must stay out of lookup');
    cache[key]={...cache[key],status:'reviewed',text:'Nhật Bản'};atomic(path.join(dir,'translations.json'),cache);
    const ids=read(path.join(dir,'registry.json')).entries['1'].senses.map(s=>s.key);
    jm.words[0].sense.reverse();atomic(input,jm);assert.equal(build(input,dir,{curated}).translated,1);
    assert.deepEqual(read(path.join(dir,'registry.json')).entries['1'].senses.map(s=>s.key),ids.reverse());
    translate(dir,{fixture:true});assert.equal(read(path.join(dir,'translations.json'))[key].text,'Nhật Bản');
    jm.words[0].sense[1].gloss[0].text='changed meaning';atomic(input,jm);
    assert.equal(build(input,dir,{curated}).translated,0,'changed source must not reuse reviewed old translation');
    assert.equal(read(path.join(dir,'translations.json'))[key].status,'reviewed');
    assert.ok(read(path.join(dir,'registry.json')).entries['1'].senses.some(s=>s.active===false));
    const again=read(path.join(dir,'entries-0001.json'));build(input,dir,{curated});
    assert.deepEqual(read(path.join(dir,'entries-0001.json')),again,'deterministic rebuild');
  } finally {fs.rmSync(root,{recursive:true,force:true});}
});
