import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {parseHTML} from 'linkedom';
import {webinarArchive} from '../src/generated/archive.mjs';
import {listArchive,archiveBrief} from '../src/archive.mjs';
import {originalDate,copyText} from '../src/archive-content.mjs';
import {createDraft} from '../src/create-draft.mjs';
import {pageFiles} from '../src/github.mjs';
import {validateData} from '../src/domain.mjs';
import {database} from './helpers.mjs';

const asOf=Date.parse('2026-12-18T12:00:00Z');
const ASSETS={async fetch(url){try{return new Response(await readFile(path.join('dist',new URL(url).pathname)));}catch{return new Response('',{status:404});}}};

test('the archive lists completed numbered events newest first, independently of Studio drafts',()=>{
 const list=listArchive(asOf);
 assert.deepEqual(list.map(x=>x.number),[95,94,93,92,91,90,89,88,87,86,85,84]);
 assert.equal(list[0].date,'2026-12-16');assert.equal(list[0].template,'debate');
 assert.equal(list[1].date,'2026-11-17');assert.equal(list[2].title,'Does pharma still need to advertise, now that we have AI?');
 assert(list.every(x=>!('data' in x)&&x.url==='https://www.impatient.health/webinars/webinar'+x.number+'/'));
 for(const n of [96,97,999,'not-a-number'])assert.throws(()=>archiveBrief(n,asOf),e=>e.status===404);
 assert(!listArchive(Date.parse('2026-11-05T12:00:00Z')).some(x=>x.number===93),'A scheduled date alone must not make an event available on its broadcast day');
 assert.equal(originalDate('2027-03-17T15:00:00Z'),'2027-03-17');
 assert.equal(originalDate('Originally broadcast 17 November 2026'),'2026-11-17');
});

test('archive imports preserve the real panel, fireside and debate content and original images',()=>{
 const panel=archiveBrief(93,asOf),fireside=archiveBrief(94,asOf),debate=archiveBrief(95,asOf);
 assert.deepEqual(panel.speakers.map(s=>s.name),['Sarah Christensen','Natalie Bloomfield','Bob Munier']);
 assert.equal(panel.hero,'/archive-assets/assets/heroes/webinar93.webp');
 assert.equal(panel.speakers[1].company,'Novo Nordisk');
 assert.equal(fireside.template,'fireside');assert.equal(fireside.speakers[0].image,'/archive-assets/webinar94/assets/erin-enhanced.jpg');
 assert.equal(fireside.topics.length,3);assert.match(fireside.copy,/Yariv Hefez and Erin Mistry/);
 assert.equal(debate.template,'debate');assert.match(debate.title,/\*profits\*.*\*potential\?\*/);
 assert.match(debate.speakers[1].argument,/isn’t being commercially ambitious enough/);
 assert.equal(debate.host.label,'Refereed by');assert.match(debate.divider,/gloves-divider-raised\.jpg$/);assert.match(debate.motion,/commercial performance first/);
 const missing=listArchive(asOf).find(x=>x.number===84);assert.equal(missing.speakerCount,5);assert.equal(missing.notes.length,2);
 assert.equal(archiveBrief(84,asOf).speakers.length,5,'Keep all original speaker names and flag missing details instead of silently omitting people');
});

test('copying an archive event creates an editable, unnumbered draft without touching Zoom or the original',async()=>{
 const env={DB:database()},original=JSON.stringify(webinarArchive);
 try{
  for(const mode of ['practice','live']){
   const w=await createDraft(env,{mode,fromArchive:93,template:'debate',date:'2031-01-01T15:00',zoom_event_id:'must-not-copy'},'owner@example.com');
   assert.equal(w.mode,mode);assert.equal(w.status,'draft');assert.equal(w.number,null);assert.equal(w.zoom_event_id,null);assert.equal(w.zoom_ticket_id,null);assert.equal(w.data.template,'panel');
   assert.equal(w.data.date,'');assert.equal(w.data.start,undefined);assert.deepEqual(w.data.questions,[]);assert.deepEqual(w.data.trackingPartners,[]);assert.equal(w.data.registrationMode,'zoom');
   for(const k of ['registrationTest','emailConfirmed','zoom_event_id','ticket_type_id'])assert.equal(w.data[k],undefined);
   assert.equal(validateData({...w.data,title:'Our new title'}).title,'Our new title');
   w.data.speakers[0].name='New speaker';
  }
  assert.equal(JSON.stringify(webinarArchive),original);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM publication_reservations').first()).n,0);
  await assert.rejects(()=>createDraft(env,{fromArchive:999},'owner@example.com'),e=>e.status===404);
 }finally{env.DB.sqlite.close();}
});

test('every archive photo and graphic is bundled, and copied pages publish without depending on the old site',async()=>{
 for(const entry of listArchive(asOf)){
  const d=archiveBrief(entry.number,asOf);
  for(const url of [d.hero,d.divider,d.host.image,...d.speakers.map(s=>s.image)].filter(Boolean)){
   assert.match(url,/^\/(?:archive-assets|template-assets)\//);
   assert((await ASSETS.fetch('https://studio.example.com'+url)).ok,url);
  }
  if(entry.notes.length)continue;
  const files=await pageFiles({ASSETS},{id:'copy-'+entry.number,mode:'practice',data:d},'https://studio.example.com','practice/copy-'+entry.number);
  const byPath=new Map(files.map(f=>[f.path,f.bytes])),folder='practice/copy-'+entry.number+'/';
  const {document}=parseHTML(new TextDecoder().decode(byPath.get(folder+'index.html')));
  for(const el of document.querySelectorAll('img[src],link[rel="stylesheet"],script[src]')){
   const src=el.getAttribute('src')||el.getAttribute('href');assert(src.startsWith('assets/'),src);assert(byPath.has(folder+src),src);
  }
  assert.equal(copyText(document.querySelector('#event-title')).replace(/\*/g,'').replace(/\s+/g,' ').trim(),entry.title.replace(/\s+/g,' ').trim());
 }
});
