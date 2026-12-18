import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {database,brief,webinar} from './helpers.mjs';
import {validateData} from '../src/domain.mjs';
import {createQuestionReview,readQuestionReview,questionReviewAction,listQuestionReviews,revokeQuestionReview} from '../src/question-review.mjs';
import {confirmExternal,publicationReady,externalURL} from '../src/external-registration.mjs';
import {getWebinar,setSetting} from '../src/store.mjs';
import {editWebinar,removeWebinar,restoreWebinar} from '../src/lifecycle.mjs';
import {documentText} from '../src/google.mjs';
import {publicImage} from '../src/assets.mjs';
import {render} from '../src/render.mjs';
import {zoneLabel,cropLimit,copyTopics,previewGeometry} from '../public/editor-helpers.js';
import {hasRatingScale} from '../src/question-guidance.mjs';
import {preparationView,reportView} from '../public/production-ui.js';

test('question review shares only a snapshot and accepts one response without updating the event',async()=>{
 const env={DB:database()},w=await webinar(env,validateData(brief));
 const created=await createQuestionReview(env,w,{email:'editor@example.com'},'https://studio.example.com'),token=created.url.split('#')[1];
 const stored=await env.DB.prepare('SELECT * FROM question_reviews WHERE id=?').bind(created.id).first();assert.ok(!JSON.stringify(stored).includes(token));
 const read=await questionReviewAction(env,{token});assert.deepEqual(Object.keys(read).sort(),['expires_at','questions','submitted','title']);assert.equal(read.questions.length,2);
 const changed=[{title:'What changes your evidence plan?',options:['A new prescribing pattern','New payer requirements','A competitor launch']}];
 await questionReviewAction(env,{token,action:'respond',reviewer:'Paul',questions:changed,notes:'Use a more concrete question.'});
 assert.equal((await listQuestionReviews(env,w.id))[0].response.questions[0].title,changed[0].title);assert.equal((await getWebinar(env,w.id)).data.questions[0].title,w.data.questions[0].title);
 await assert.rejects(()=>questionReviewAction(env,{token,action:'respond',reviewer:'Another reviewer',questions:changed}),e=>e.status===409);
 await revokeQuestionReview(env,w.id,created.id);await assert.rejects(()=>readQuestionReview(env,token),e=>e.status===410);env.DB.sqlite.close();
});

test('expired question review links cannot expose or change questions',async()=>{const env={DB:database()},w=await webinar(env,validateData(brief)),r=await createQuestionReview(env,w,{email:'editor@example.com'},'https://studio.example.com');await env.DB.prepare('UPDATE question_reviews SET expires_at=? WHERE id=?').bind('2000-01-01',r.id).run();await assert.rejects(()=>readQuestionReview(env,r.url.split('#')[1]),e=>e.status===410);env.DB.sqlite.close();});

test('external registration requires an explicit check, and changing the destination invalidates it',async()=>{
 const env={DB:database()},w=await webinar(env,validateData({...brief,registrationMode:'external',registrationUrl:'https://events.example.com/form',questions:[]}));
 await env.DB.prepare('UPDATE webinars SET zoom_event_id=NULL,zoom_ticket_id=NULL,status=? WHERE id=?').bind('draft',w.id).run();
 await assert.rejects(()=>publicationReady({...w,zoom_event_id:null}),/check/);
 const checked=await confirmExternal(env,w.id,{email:'editor@example.com'});await publicationReady(checked);
 const edited=await editWebinar(env,w.id,{...checked.data,registrationUrl:'https://events.example.com/other'},checked.revision,'editor@example.com');assert.equal(edited.data.externalChecked,undefined);await assert.rejects(()=>publicationReady(edited),/check/);
 assert.throws(()=>externalURL('https://127.0.0.1/form'));assert.throws(()=>externalURL('http://events.example.com/form'));env.DB.sqlite.close();
});

test('co-branding and external registration render without replacing the Impatient logo',()=>{
 const data=validateData({...brief,registrationMode:'external',registrationUrl:'https://events.example.com/form',coBrand:true,sponsorLogo:'https://images.example.com/logo.png',sponsorLogoRatio:4,sponsor:'Example partner'}),html=render({id:'external-test',mode:'live',data},{origin:'https://studio.example.com'}),{document}=parseHTML(html);
 assert.equal(document.querySelectorAll('.co-brand-lockup img').length,2);assert.equal(document.querySelector('.partner-logo').getAttribute('alt'),'Example partner');assert.ok(html.includes('"externalURL":"https://events.example.com/form"'));assert.ok(document.querySelector('header .wordmark'));
});

test('hidden webinars remain recoverable without contacting Zoom',async()=>{const env={DB:database()},w=await webinar(env,validateData(brief)),original=globalThis.fetch;globalThis.fetch=async()=>{throw new Error('Unexpected Zoom call');};try{await removeWebinar(env,w.id,{confirm:w.id},'editor@example.com');assert.ok((await getWebinar(env,w.id)).deleted_at);await restoreWebinar(env,w.id,'editor@example.com');assert.equal((await getWebinar(env,w.id)).deleted_at,null);}finally{globalThis.fetch=original;env.DB.sqlite.close();}});

test('missing Zoom event can be removed without needing deletion permission',async()=>{
 const env={DB:database(),SETTINGS_KEY:'synthetic'},w=await webinar(env,validateData(brief));for(const [key,value] of [['zoomAccount',crypto.randomUUID()],['zoomClient','test'],['zoomSecret','test']])await setSetting(env,key,value);await env.DB.prepare('INSERT INTO zoom_creation VALUES(?,?,?,?,?,?)').bind(w.id,'hash','created',w.zoom_event_id,'now','now').run();
 const original=globalThis.fetch;globalThis.fetch=async(url,init={})=>{assert.notEqual(init.method,'DELETE');return String(url).includes('/oauth/token')?Response.json({access_token:'test',expires_in:3600}):Response.json({message:'Not found'},{status:404});};try{await removeWebinar(env,w.id,{confirm:w.id,deleteZoom:true},'editor@example.com');assert.equal((await getWebinar(env,w.id)).status,'closed');}finally{globalThis.fetch=original;env.DB.sqlite.close();}
});

test('public Google copy imports without a personal Google connection',async()=>{
 const env={DB:database()},original=globalThis.fetch;globalThis.fetch=async url=>{assert.equal(String(url),'https://docs.google.com/document/d/exampleDoc123/export?format=txt');return new Response('A sufficiently long webinar title\n\nApproved body copy, preserved as written.',{headers:{'content-type':'text/plain'}});};try{assert.ok((await documentText(env,'https://docs.google.com/document/d/exampleDoc123/edit?usp=sharing')).includes('Approved body copy'));}finally{globalThis.fetch=original;env.DB.sqlite.close();}
});

test('private Google docs request a connection and never import a login page',async()=>{
 const env={DB:database()},original=globalThis.fetch;globalThis.fetch=async()=>new Response('<html>Sign in</html>',{headers:{'content-type':'text/html'}});try{await assert.rejects(()=>documentText(env,'https://docs.google.com/document/d/privateDoc123/edit'),/Connect|connect|private/i);}finally{globalThis.fetch=original;env.DB.sqlite.close();}
});

test('free Unsplash photo pages use the image, but premium links require a licensed upload',async()=>{
 const original=globalThis.fetch;let premium=false,requested=[];globalThis.fetch=async url=>{requested.push(String(url));if(String(url).startsWith('https://unsplash.com/'))return new Response(`<meta property="og:image" content="https://${premium?'plus':'images'}.unsplash.com/photo-test?auto=format&amp;w=800">`,{headers:{'content-type':'text/html'}});return new Response(new Uint8Array([255,216,255]),{headers:{'content-type':'image/jpeg'}});};try{await publicImage('https://unsplash.com/photos/free-test');assert.ok(requested[1].includes('fm=jpg'));assert.ok(!requested[1].includes('auto='));premium=true;await assert.rejects(()=>publicImage('https://unsplash.com/photos/premium-test'),/Unsplash\+/);assert.equal(requested.length,3);}finally{globalThis.fetch=original;}
});

test('time-zone labels use the event season; crop limits protect low-resolution photos',()=>{assert.equal(zoneLabel('Europe/London','2027-02-10T15:00'),'GMT (London)');assert.equal(zoneLabel('Europe/London','2027-07-10T15:00'),'BST (London)');assert.equal(zoneLabel('America/New_York','2027-02-10T15:00'),'EST (New York)');assert.equal(cropLimit(400,400).max,1);assert.equal(cropLimit(2400,2400).max,3);assert.deepEqual(copyTopics('Intro\n\n- One topic\n- Another'),['One topic','Another']);});

test('question guidance rejects generic rating scales without rejecting nuanced choices',()=>{assert.equal(hasRatingScale([{options:['Very confident','Somewhat confident','Neutral','Very unconfident']}]),true);assert.equal(hasRatingScale([{options:['Payer evidence gaps','Fragmented market signals','A new competitor','No agreed owner']}]),false);});

test('agenda-only exports are distinct from final preparation, with Zoom results as the primary report action',()=>{
 const w={id:'test',mode:'practice',data:validateData(brief),jobs:[]},pack={created_at:'2026-12-18T12:00:00Z',totalMinutes:60,agenda:[],questions:[],issues:[]};const draft=preparationView('prep-draft',{draftPack:pack},w,{googleExport:true});assert.ok(draft.includes('Create the agenda to share with speakers'));assert.ok(!draft.includes('<h2>Draft the agenda document'));assert.ok(draft.includes('data-scope="agenda"'));assert.ok(!draft.includes('Preview facilitator'));
 const final=preparationView('prep-final',{},w,{});assert.ok(final.includes('The final pack contains'));assert.ok(final.includes('optional'));
 const report=reportView({},w);assert.ok(report.indexOf('Retrieve results from Zoom')<report.indexOf('<details>'));
});

test('image host failures explain the fallback without discarding an existing photo',async()=>{
 const original=globalThis.fetch;globalThis.fetch=async()=>new Response('',{status:403});try{await assert.rejects(()=>publicImage('https://unsplash.com/photos/example'),e=>e.message.includes('Unsplash')&&e.message.includes('HTTP 403')&&e.message.includes('previous image'));}finally{globalThis.fetch=original;}
});
test('laptop preview keeps a real laptop viewport when scaled into a narrow editor',()=>{
 const laptop=previewGeometry(800),mobile=previewGeometry(800,true),narrow=previewGeometry(320,true);
 assert.equal(laptop.width,1366);assert.equal(laptop.scale,800/1366);assert.equal(mobile.width,390);assert.equal(mobile.scale,1);assert.equal(mobile.left,205);assert.equal(narrow.scale,320/390);
});
