import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {database,brief,webinar} from './helpers.mjs';
import {confirmLaunch,eventDefinition} from '../src/zoom-launch.mjs';
import {zoomQuestions,validateData} from '../src/domain.mjs';
import {cloneWebinar} from '../src/clone.mjs';
import {exampleBrief} from '../src/examples.mjs';
import {pageFiles,checkFolderOwnership,publishPractice,practiceFile} from '../src/github.mjs';
import {publicImageURL,publicImage,assetBytes,imageExtension} from '../src/assets.mjs';
import {setSetting,artifact} from '../src/store.mjs';
import {parseHTML} from 'linkedom';

const ASSETS={async fetch(url){try{return new Response(await readFile(path.join('dist',new URL(url).pathname)));}catch{return new Response('',{status:404});}}};
for(const type of ['panel','fireside','debate'])test('Published '+type+' carries every image, font and script in its own folder',async()=>{
  const w={id:'test-'+type,mode:'live',data:exampleBrief(type)};
  const files=await pageFiles({ASSETS},w,'https://studio.example.com',98);
  const byPath=new Map(files.map(x=>[x.path,x.bytes]));
  const {document}=parseHTML(new TextDecoder().decode(byPath.get('webinar98/index.html')));
  for(const el of document.querySelectorAll('img[src],script[src],link[rel="stylesheet"],link[rel*="icon"]')){
    const value=el.getAttribute('src')||el.getAttribute('href');
    assert(value.startsWith('assets/'),value);
    assert(byPath.has('webinar98/'+value),value);
    if(el.localName==='img')assert.match(value,/\.(png|jpg|webp|gif)$/);
  }
  assert(byPath.has('webinar98/assets/playfair-bold-italic.ttf'));
  assert(byPath.has('webinar98/assets/Playfair-OFL.txt'));
  assert.equal(JSON.parse(new TextDecoder().decode(byPath.get('webinar98/.studio.json'))).webinar_id,w.id);
});

test('A live clone owns uploaded images and drops all registration state',async()=>{
  const bytes=new Uint8Array([137,80,78,71,13,10,26,10]);
  const objects=new Map([['old/image',bytes]]);
  const env={DB:database(),FILES:{async get(k){return objects.has(k)?{body:objects.get(k)}:null;},async put(k,b){objects.set(k,new Uint8Array(await new Response(b).arrayBuffer()));},async delete(k){objects.delete(k);}}};
  const source=await webinar(env,{...validateData(brief),hero:'/api/files/photo',registrationTest:{at:'old'},emailConfirmed:true,webinarId:'old-webinar'});
  source.data.host.image='/api/files/photo';
  await env.DB.prepare('INSERT INTO files VALUES (?,?,?,?,?,?,?,?,1,?)').bind('photo',source.id,'photo.png','image/png',bytes.length,'image','old/image',null,new Date().toISOString()).run();
  const live=await cloneWebinar(env,source,{live:true,actor:'tester@example.com'});
  assert.equal(live.mode,'live');assert.equal(live.number,null);assert.equal(live.zoom_event_id,null);assert.equal(live.zoom_ticket_id,null);
  assert.equal(live.data.emailConfirmed,undefined);assert.equal(live.data.registrationTest,undefined);assert.equal(live.data.webinarId,undefined);
  assert.notEqual(live.data.hero,source.data.hero);assert.equal(live.data.hero,live.data.host.image);
  const f=await env.DB.prepare('SELECT * FROM files WHERE webinar_id=?').bind(live.id).first();
  assert.deepEqual(objects.get(f.key),bytes);assert(objects.has('old/image'));assert.equal(objects.size,2);
});

test('Image downloads reject internal addresses, unsafe redirects and HTML',async()=>{
  for(const u of ['http://example.org/a.png','https://127.0.0.1/x','https://[::1]/x','https://localhost/x','https://internal/x','https://user:pass@example.org/a'])assert.throws(()=>publicImageURL(u));
  const original=globalThis.fetch;globalThis.fetch=async()=>new Response('',{status:302,headers:{location:'https://127.0.0.1/private'}});
  try{await assert.rejects(()=>publicImage('https://example.org/image'));}finally{globalThis.fetch=original;}
  assert.throws(()=>imageExtension(new TextEncoder().encode('<html>sign in</html>')));
  await assert.rejects(()=>assetBytes(new Response(new Uint8Array(30)),20));
});

test('Publishing refuses to overwrite a folder owned by another workflow',async()=>{
  const original=globalThis.fetch,env={DB:database(),SETTINGS_KEY:'test-key'};
  await setSetting(env,'githubToken','synthetic-test-token');
  let marker=false,owner='other';
  globalThis.fetch=async url=>Response.json(String(url).endsWith('/root')?{tree:[{path:'webinar98',sha:'folder'}]}:String(url).endsWith('/folder')?{tree:marker?[{path:'.studio.json',sha:'marker'}]:[]}:{content:btoa(JSON.stringify({webinar_id:owner}))});
  try{
    await assert.rejects(()=>checkFolderOwnership(env,'root',98,'ours'));
    marker=true;await assert.rejects(()=>checkFolderOwnership(env,'root',98,'ours'));
    owner='ours';await assert.doesNotReject(()=>checkFolderOwnership(env,'root',98,'ours'));
  }finally{globalThis.fetch=original;}
});

test('Practice publishing exercises GitHub without changing main or allocating a number',async()=>{
  const original=globalThis.fetch,env={DB:database(),SETTINGS_KEY:'test-key',GITHUB_TOKEN:'synthetic',ASSETS};
  let w=await webinar(env,{...exampleBrief('fireside'),registrationTest:{guest:true,email:'tester@example.com',ticketId:'test',questions:true,consent:true,tracking:true}});
  Object.assign(env,{ZOOM_ACCOUNT_ID:'synthetic-account',ZOOM_CLIENT_ID:'synthetic-client',ZOOM_CLIENT_SECRET:'synthetic-secret'});
  w.zoom_session_id='abc';
  w=await confirmLaunch(env,w,{revision:w.revision,lobbyPage:'https://events.zoom.us/e/zess/build/test-event/lobby/configuration',lobbyText:w.data.copy.replace(/\*/g,''),nativeGuest:true,signedOut:true},'tester@example.com');
  const requests=[],blobs=new Map();let branchExists=false,tree=[];
  globalThis.fetch=async(url,init={})=>{
    const u=new URL(url),method=init.method||'GET',data=init.body?JSON.parse(init.body):null;
    requests.push({path:u.pathname,method,data});
    if(u.pathname.endsWith('/oauth/token'))return Response.json({access_token:'synthetic'});
    if(u.pathname.endsWith('/events/test-event'))return Response.json({...eventDefinition(w),status:'PUBLISHED'});
    if(u.pathname.endsWith('/sessions'))return Response.json({sessions:[{session_id:'abc',webinar_id:123,type:2}]});
    if(u.pathname.endsWith('/questions'))return Response.json(zoomQuestions(w.data));
    if(u.pathname.endsWith('/ticket_types'))return Response.json({ticket_types:[{ticket_type_id:w.zoom_ticket_id,free:true}]});
    if(u.pathname.endsWith('/git/blobs')&&method==='POST'){
      const sha='blob-'+blobs.size;blobs.set(sha,data);return Response.json({sha});
    }
    if(u.pathname.includes('/git/blobs/'))return Response.json(blobs.get(u.pathname.split('/').pop()));
    if(u.pathname.endsWith('/git/ref/heads/main'))return Response.json({object:{sha:'main-head'}});
    if(u.pathname.includes('/git/ref/heads/studio-practice-'))return branchExists?Response.json({object:{sha:'main-head'}}):Response.json({message:'Not Found'},{status:404});
    if(u.pathname.endsWith('/git/refs')&&method==='POST'){branchExists=true;return Response.json({ref:data.ref});}
    if(u.pathname.endsWith('/git/commits/main-head'))return Response.json({tree:{sha:'main-tree'}});
    if(u.pathname.endsWith('/git/trees')&&method==='POST'){tree=data.tree;return Response.json({sha:'practice-tree'});}
    if(u.pathname.endsWith('/git/commits')&&method==='POST')return Response.json({sha:'practice-commit'});
    if(u.pathname.includes('/git/refs/heads/studio-practice-')&&method==='PATCH')return Response.json({object:{sha:data.sha}});
    if(u.pathname.endsWith('/git/trees/practice-tree'))return Response.json({tree,truncated:false});
    throw new Error('Unexpected GitHub operation: '+method+' '+u.pathname);
  };
  try{
    const result=await publishPractice(env,w,'https://studio.example.com','tester@example.com');
    assert.equal(result.url,'https://studio.example.com/practice/'+w.id+'/');
    assert(tree.length>5);assert(tree.every(f=>f.path.startsWith('practice/'+w.id+'/')));
    assert(!requests.some(r=>r.method!=='GET'&&r.path.endsWith('/heads/main')));
    assert.equal((await env.DB.prepare('SELECT COUNT(*) AS count FROM publication_reservations').first()).count,0);
    assert.equal((await env.DB.prepare('SELECT number FROM webinars WHERE id=?').bind(w.id).first()).number,null);
    await artifact(env,w.id,'publish-practice',result);
    const response=await practiceFile(env,w.id);
    assert.equal(response.headers.get('content-type'),'text/html; charset=utf-8');
    assert.equal(response.headers.get('cache-control'),'private, no-store');
    const html=await response.text();
    assert.match(html,/assets\/[a-f0-9]+\.js/);
    assert.match(html,new RegExp('/api/public/'+w.id+'/register'));
    await assert.rejects(()=>practiceFile(env,w.id,'../../studio/src/worker.mjs'));
    await assert.rejects(()=>practiceFile(env,w.id,'.studio.json'));
  }finally{globalThis.fetch=original;}
});

test('Practice publishing refuses a live draft or an unverified registration',async()=>{
  const env={DB:database(),ASSETS},w={id:'test',mode:'practice',status:'practice-ready',data:exampleBrief('panel')};
  await assert.rejects(()=>publishPractice(env,w,'https://studio.example.com','tester'),/Verify your test registration/);
  await assert.rejects(()=>publishPractice(env,{...w,mode:'live'},'https://studio.example.com','tester'),/Only a practice webinar/);
  await assert.rejects(()=>pageFiles(env,w,'https://studio.example.com','../../webinar95'),/Invalid publication destination/);
});
