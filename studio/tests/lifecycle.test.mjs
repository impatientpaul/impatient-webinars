import test from 'node:test';
import assert from 'node:assert/strict';
import {database,brief,webinar} from './helpers.mjs';
import {validateData,zoomQuestions} from '../src/domain.mjs';
import {setSetting,getWebinar} from '../src/store.mjs';
import {editWebinar,removeWebinar,automaticRegistration,removeTestRegistration} from '../src/lifecycle.mjs';
import {createEventOnce} from '../src/zoom-create.mjs';

async function setup(){const env={DB:database(),SETTINGS_KEY:'lifecycle-test'};for(const [k,v]of [['zoomAccount',crypto.randomUUID()],['zoomClient','synthetic-client'],['zoomSecret','synthetic-secret']])await setSetting(env,k,v);const w=await webinar(env,validateData({...brief,registrationTest:{questions:true},emailConfirmed:true}));w.data.registrationTest={questions:true};w.data.emailConfirmed=true;await env.DB.prepare('UPDATE webinars SET data=? WHERE id=?').bind(JSON.stringify(w.data),w.id).run();return {env,w};}

test('photo changes preserve event, registration verification and consent, with no Zoom mutation',async()=>{
 const {env,w}=await setup(),original=globalThis.fetch;globalThis.fetch=async()=>{throw new Error('Unexpected network call');};try{
 const next=await editWebinar(env,w.id,{...w.data,hero:'https://images.unsplash.com/new.jpg',heroX:35,heroZoom:1.6},w.revision,'owner@example.com');assert.equal(next.zoom_event_id,w.zoom_event_id);assert.equal(next.data.heroZoom,1.6);assert.deepEqual(next.data.registrationTest,w.data.registrationTest);assert.equal(next.data.emailConfirmed,true);
 await assert.rejects(()=>editWebinar(env,w.id,next.data,w.revision,'owner@example.com'),e=>e.status===409);
 }finally{globalThis.fetch=original;env.DB.sqlite.close();}
});

test('removing registration questions updates the same event and requires a fresh registration check',async()=>{
 const {env,w}=await setup(),original=globalThis.fetch;let stored=zoomQuestions(w.data),writes=[];globalThis.fetch=async(url,init={})=>{if(String(url).includes('/oauth/token'))return Response.json({access_token:'synthetic',expires_in:3600});assert.ok(String(url).endsWith('/events/test-event/questions'));if(init.method==='PUT'){stored=JSON.parse(init.body);writes.push(init.method);}return Response.json(stored);};try{
 const next=await editWebinar(env,w.id,{...w.data,questions:[]},w.revision,'owner@example.com');assert.equal(next.zoom_event_id,w.zoom_event_id);assert.equal(stored.custom_questions.length,1);assert.equal(stored.custom_questions[0].title,w.data.consent);assert.equal(next.data.registrationTest,undefined);assert.equal(next.data.emailConfirmed,undefined);assert.deepEqual(writes,['PUT']);
 }finally{globalThis.fetch=original;env.DB.sqlite.close();}
});

test('deletion refuses an unowned Zoom event; list-only deletion does not contact Zoom',async()=>{
 const {env,w}=await setup(),original=globalThis.fetch;globalThis.fetch=async()=>{throw new Error('Unexpected Zoom mutation');};try{
 await assert.rejects(()=>removeWebinar(env,w.id,{confirm:w.id,deleteZoom:true},'owner@example.com'),/wasn’t created here/);assert.equal((await getWebinar(env,w.id)).deleted_at,null);
 await removeWebinar(env,w.id,{confirm:w.id,deleteZoom:false},'owner@example.com');assert.ok((await getWebinar(env,w.id)).deleted_at);assert.equal((await getWebinar(env,w.id)).status,'practice-ready');
 }finally{globalThis.fetch=original;env.DB.sqlite.close();}
});

test('deletion verifies removal of only the exact app-owned Zoom event',async()=>{
 const {env,w}=await setup(),original=globalThis.fetch;await env.DB.prepare('INSERT INTO zoom_creation VALUES(?,?,?,?,?,?)').bind(w.id,'hash','created',w.zoom_event_id,'now','now').run();let removed=false;globalThis.fetch=async(url,init={})=>{if(String(url).includes('/oauth/token'))return Response.json({access_token:'synthetic',expires_in:3600});assert.ok(String(url).endsWith('/events/test-event'));if(init.method==='DELETE'){removed=true;return new Response(null,{status:204});}return Response.json({message:'Not found'},{status:removed?404:200});};try{
 assert.deepEqual(await removeWebinar(env,w.id,{confirm:w.id,deleteZoom:true},'owner@example.com'),{removed:true,zoom_deleted:true});assert.equal((await getWebinar(env,w.id)).status,'closed');
 }finally{globalThis.fetch=original;env.DB.sqlite.close();}
});

test('automatic registration verifies and removes only its own ticket, preserving the proof',async()=>{
 const {env,w}=await setup(),original=globalThis.fetch;const user={email:'owner@example.com',name:'Owner'};let ticket=null,posts=0,deletes=0;globalThis.fetch=async(url,init={})=>{if(String(url).includes('/oauth/token'))return Response.json({access_token:'synthetic',expires_in:3600});if(init.method==='POST'){posts++;const p=JSON.parse(init.body);ticket={...p.tickets[0],ticket_id:'my-test',event_join_link:'https://events.zoom.us/ejl/private',authentication_method:'no_auth',registration_source:p.registration_source};return Response.json({tickets:[ticket],errors:[]},{status:201});}if(String(url).endsWith('/tickets/my-test')){if(init.method==='DELETE'){ticket=null;deletes++;return new Response(null,{status:204});}return ticket?Response.json(ticket):Response.json({message:'Not found'},{status:404});}return Response.json({tickets:ticket?[ticket]:[]});};try{
 assert.equal((await automaticRegistration(env,w.id,user)).success,true);assert.equal(posts,1);assert.ok((await getWebinar(env,w.id)).data.registrationTest);
 await assert.rejects(()=>removeTestRegistration(env,w.id,{email:'other@example.com'}),/isn’t an automatic/);assert.equal(deletes,0);
 await removeTestRegistration(env,w.id,user);assert.equal(deletes,1);const after=await getWebinar(env,w.id);assert.ok(after.data.registrationTest);assert.ok(after.data.testRegistration.removed);assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM registrations').first()).n,0);
 await automaticRegistration(env,w.id,user);assert.equal(posts,2);
 }finally{globalThis.fetch=original;env.DB.sqlite.close();}
});

test('a definitive licence rejection can retry a different date without cloning',async()=>{
 const env={DB:database()};let calls=0;const create=async()=>{if(++calls===1)throw Object.assign(new Error('Licence limit'),{upstreamStatus:400});return {event_id:'one-event'};};await assert.rejects(()=>createEventOnce(env,'draft',{date:'first'},create),/Licence/);assert.equal(await createEventOnce(env,'draft',{date:'second'},create),'one-event');assert.equal(calls,2);env.DB.sqlite.close();
});

test('another test record never authorises deletion of a manual registration',async()=>{
 const {env,w}=await setup(),original=globalThis.fetch;globalThis.fetch=async()=>{throw new Error('Must not touch Zoom');};
 const {hash}=await import('../src/util.mjs');await env.DB.prepare('INSERT INTO registrations(id,webinar_id,email_hash,status,ticket_id,data,tracking,consent_at,consent_text,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').bind('manual-registration',w.id,await hash(w.id+':owner@example.com'),'confirmed','manual-ticket','{}','{}','now','Consent','now','now').run();
 w.data.testRegistration={createdHere:true,email:'another@example.com',ticketId:'another-ticket',registrationId:'another-id'};await env.DB.prepare('UPDATE webinars SET data=? WHERE id=?').bind(JSON.stringify(w.data),w.id).run();
 try{await assert.rejects(()=>automaticRegistration(env,w.id,{email:'owner@example.com',name:'Owner'}),/already registered/);await assert.rejects(()=>removeTestRegistration(env,w.id,{email:'owner@example.com'}),/isn’t an automatic/);assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM registrations').first()).n,1);}finally{globalThis.fetch=original;env.DB.sqlite.close();}
});
