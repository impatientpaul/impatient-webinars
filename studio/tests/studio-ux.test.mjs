import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';
import {database} from './helpers.mjs';
import {createDraft} from '../src/create-draft.mjs';
import {listArchive} from '../src/archive.mjs';
import {clientSession,updateProfile} from '../src/studio-account.mjs';
import {production,saveProduction,productionInput} from '../src/production.mjs';
import {TEMPLATES,validateData} from '../src/domain.mjs';
import {signInSession,progressFor} from '../public/studio-state.js';

async function userDB(){const env={DB:database(),SETTINGS_KEY:'synthetic-test-key'};for(const email of ['owner@example.com','editor@example.com'])await env.DB.prepare('INSERT INTO users VALUES(?,?,?,?,0,?)').bind(email,'Original name',email.startsWith('owner')?'admin':'editor','untouched-synthetic-hash',new Date().toISOString()).run();return env;}

test('first sign-in fetches the full session before displaying template choices',async()=>{
  const calls=[];const session=await signInSession(async(path,method,data)=>{calls.push({path,method,data});return path==='/api/login'?{user:{email:'owner@example.com'},csrf:'login-only'}:{user:{email:'owner@example.com',csrf:'saved-csrf'},templates:TEMPLATES,features:{copySuggestions:false}};},{email:'owner@example.com',password:'synthetic password'});
  assert.deepEqual(calls.map(x=>x.path),['/api/login','/api/session']);assert.equal(session.csrf,'saved-csrf');assert.equal(session.templates.length,3);assert.equal(session.features.copySuggestions,false);
});

test('session exposes feature availability without any connection credentials',async()=>{
  const env=await userDB();Object.assign(env,{ZOOM_ACCOUNT_ID:'synthetic-account',ZOOM_CLIENT_ID:'synthetic-client',ZOOM_CLIENT_SECRET:'synthetic-secret',GITHUB_TOKEN:'synthetic-publishing-secret'});
  const data=await clientSession(env,{email:'editor@example.com',role:'editor',csrf:'existing-session'});
  assert.equal(data.templates.length,3);assert.equal(data.features.publishing,true);assert.equal(data.features.copySuggestions,false);assert.equal(data.features.documentImport,false);assert.ok(!JSON.stringify(data).includes('synthetic-'));
  assert.equal((await clientSession(env,null)).features.publishing,false);env.DB.sqlite.close();
});

test('profile edits change only the signed-in user’s name',async()=>{
  const env=await userDB();const actor={email:'editor@example.com',name:'Old',role:'editor'};
  const result=await updateProfile(env,actor,{name:'  New name  ',email:'owner@example.com',role:'admin',password:'not-accepted'});
  assert.equal(result.name,'New name');assert.equal(result.role,'editor');
  const editor=await env.DB.prepare('SELECT * FROM users WHERE email=?').bind(actor.email).first();assert.equal(editor.name,'New name');assert.equal(editor.password,'untouched-synthetic-hash');assert.equal(editor.role,'editor');
  assert.equal((await env.DB.prepare('SELECT name FROM users WHERE email=?').bind('owner@example.com').first()).name,'Original name');
  await assert.rejects(()=>updateProfile(env,actor,{name:'  '}),e=>e.status===400);await assert.rejects(()=>updateProfile(env,actor,{name:'x'.repeat(101)}),e=>e.status===400);env.DB.sqlite.close();
});

test('test and real starter choices create isolated, unnumbered drafts without Zoom calls',async()=>{
  const env={DB:database()};for(const mode of ['practice','live'])for(const template of ['panel','fireside','debate']){
    const d=await createDraft(env,{mode,template,fromExample:template},'owner@example.com');assert.equal(d.mode,mode);assert.equal(d.status,'draft');assert.equal(d.number,null);assert.equal(d.zoom_event_id,null);assert.equal(d.data.template,template);assert.equal(d.data.registrationTest,undefined);assert.equal(d.data.emailConfirmed,undefined);assert.equal(d.data.questions.length,2);assert.equal(d.data.date,'');assert.equal(d.data.start,undefined);
  }
  const blank=await createDraft(env,{mode:'live',template:'fireside'},'owner@example.com');assert.equal(blank.data.speakers.length,2);assert.equal(blank.data.questions.length,0);assert.equal(blank.data.title,'');assert.ok(blank.data.host.image);
  await assert.rejects(()=>createDraft(env,{mode:'published'},'owner@example.com'),e=>e.status===400);assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM publication_reservations').first()).n,0);env.DB.sqlite.close();
});

test('saved-webinar status tells users the next useful step',()=>{
  assert.deepEqual(progressFor({mode:'practice',status:'practice-ready'}),{label:'Ready to test registration',step:'publish',tone:'pending'});
  assert.equal(progressFor({mode:'live',status:'registration-ready',registrationTest:true,emailConfirmed:true}).label,'Ready to publish');assert.equal(progressFor({mode:'live',status:'published'}).label,'Published');assert.equal(progressFor({status:'draft'}).step,'brief');
});

test('homepage first sign-in opens the template chooser and creates an empty test draft',async()=>{
  const env=await userDB(),{window,document}=parseHTML(readFileSync(new URL('../public/index.html',import.meta.url),'utf8'));
  let signedIn=false,hash='',created;
  const original={};for(const key of ['window','document','location','history','fetch','FormData','Image','ResizeObserver'])original[key]=globalThis[key];
  window.HTMLElement.prototype.showModal=function(){this.setAttribute('open','');};window.HTMLElement.prototype.close=function(){this.removeAttribute('open');};window.scrollTo=()=>{};
  const location={pathname:'/',search:'',origin:'https://studio.example.com',reload(){},get hash(){return hash;},set hash(value){hash=value.startsWith('#')?value:'#'+value;setImmediate(()=>window.dispatchEvent(new window.Event('hashchange')));}};
  const history={replaceState(_a,_b,value){hash=value.includes('#')?value.slice(value.indexOf('#')):'';}};
  class FormDataMock{constructor(form){this.entries=[...form.querySelectorAll('input,textarea,select')].filter(e=>e.name&&(!(e.type==='checkbox'||e.type==='radio')||e.checked||e.hasAttribute('checked'))).map(e=>[e.name,e.value||e.getAttribute('value')||(e.type==='checkbox'?'on':'')]);}[Symbol.iterator](){return this.entries[Symbol.iterator]();}}
  const actor={email:'owner@example.com',name:'Owner',role:'admin',csrf:'synthetic-session'};
  const fetchMock=async(path,init={})=>{
    let result;if(path==='/api/session')result={...await clientSession(env,signedIn?actor:null)};
    else if(path==='/api/login'){signedIn=true;result={user:{email:actor.email,name:actor.name,role:actor.role},csrf:actor.csrf};}
    else if(path==='/api/webinars'&&init.method==='POST'){created=await createDraft(env,JSON.parse(init.body),actor.email);result=created;}
    else if(path==='/api/webinars')result=[];
    else if(path==='/api/webinar-archive')result=listArchive(Date.parse('2026-12-18T12:00:00Z'));
    else if(path==='/api/webinars/'+created?.id){if(init.method==='PATCH')created.data=validateData(JSON.parse(init.body).data);result={...created,artifacts:[],jobs:[],files:[]};}
    else if(path==='/api/webinars/'+created?.id+'/production'){result=init.method==='PATCH'?await saveProduction(env,created.id,productionInput(JSON.parse(init.body).data),JSON.parse(init.body).revision):await production(env,created.id);}
    else if(path==='/api/webinars/'+created?.id+'/image-import')result={url:'/api/files/imported-image'};
    else if(path==='/api/settings')result={managed:[],configured:{},zoomHub:'',openaiModel:''};
    else if(path==='/api/profile')result={user:await updateProfile(env,actor,JSON.parse(init.body))};
    else throw new Error('Unexpected request '+path);
    return Response.json(result);
  };
  class ImageMock{naturalWidth=640;naturalHeight=480;async decode(){}}
  class ResizeObserverMock{constructor(fn){this.fn=fn;}observe(){this.fn();}disconnect(){}}
  Object.assign(globalThis,{window,document,location,history,fetch:fetchMock,FormData:FormDataMock,Image:ImageMock,ResizeObserver:ResizeObserverMock});
  try{
    await import('../public/studio.js?first-sign-in-test');
    document.querySelector('#notice').hidden=false;document.querySelector('#notice').textContent='Earlier sign-in error';
    document.querySelector('[name=email]').value=actor.email;document.querySelector('[name=password]').value='synthetic password';
    const login=document.querySelector('#login-form');await login.onsubmit({preventDefault(){},target:login});
    assert.equal(document.querySelector('h1').textContent,'Your webinars');assert.ok(document.querySelector('#saved-title'));assert.ok(!document.querySelector('#app').textContent.includes('Your next conversation'));
    assert.equal(document.querySelector('#notice').hidden,true,'A successful sign-in clears an earlier error');
    document.querySelector('[data-action=start][data-mode=practice]').click();await new Promise(r=>setImmediate(r));
    assert.equal(document.querySelectorAll('.template-option').length,3);assert.ok(document.querySelector('dialog[open]'));
    const form=document.querySelector('#new-webinar-form');await form.onsubmit({preventDefault(){},target:form});await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
    assert.equal(created.data.title,'');assert.equal(created.data.questions.length,0);assert.ok(!document.querySelector('#app').textContent.includes('Would you sign off'));assert.equal(created.mode,'practice');assert.equal(created.number,null);assert.equal(document.querySelector('#step-body h2').textContent,'Webinar details');assert.equal(document.querySelectorAll('.steps button').length,5);
    assert.ok(!document.querySelector('#notice').textContent.includes('undefined'));assert.equal(document.querySelector('dialog'),null);
    document.querySelector('[data-step=design]').click();await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));assert.equal(document.querySelectorAll('.templates .template').length,3);assert.ok(!document.querySelector('.template-change').hasAttribute('open'));assert.equal(document.querySelector('#step-body h2').textContent,'Speakers and images');
    const heroLink=document.querySelector('[data-image-link="hero"]'),speakerLink=document.querySelector('[data-image-link="speakers.0.image"]');
    heroLink.value='https://example.com/main.jpg';speakerLink.value='https://example.com/speaker.jpg';
    for(const link of [heroLink,speakerLink])link.dispatchEvent(new window.Event('input'));
    document.querySelector('[data-action="image-import"][data-key="hero"]').click();await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
    assert.equal(created.data.hero,'/api/files/imported-image');
    assert.equal(document.querySelector('[data-image-link="hero"]').value,'');
    assert.equal(document.querySelector('[data-image-link="speakers.0.image"]').value,'https://example.com/speaker.jpg','Loading one image must not erase the other pending links');
    document.querySelector('[data-step=registration]').click();await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));assert.equal(document.querySelector('#step-body h2').textContent,'Registration form');
    document.querySelector('[data-step=publish]').click();await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));assert.equal(document.querySelectorAll('.check-step').length,2);assert.ok(document.querySelector('[data-action=prepare-zoom]'));assert.equal(document.querySelector('[data-action=automatic-test]'),null);assert.ok(document.querySelector('[data-action=publish-practice]').disabled);
    document.querySelector('[data-stage=agenda]').click();await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));assert.equal(document.querySelectorAll('.steps button').length,1);assert.equal(document.querySelector('h1').textContent,'Draft the agenda document');assert.equal(document.querySelector('#step-body h2'),null);
    const notes=document.querySelector('[data-production=prepNotes]');notes.value='Ask about patient access.';notes.dispatchEvent(new window.Event('input'));document.querySelector('[data-stage=prepare]').click();await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));assert.equal((await production(env,created.id)).data.prepNotes,'Ask about patient access.');assert.equal(document.querySelector('#step-body h2').textContent,'Prepare the final documents and slides');
    document.querySelector('[data-stage=after]').click();await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));assert.equal(document.querySelector('#step-body h2').textContent,'Report and follow-up');assert.equal((await production(env,created.id)).revision,1,'Navigation without edits must not invalidate a running draft job');assert.ok(!document.querySelector('#app').textContent.includes('Video editing'));
    location.hash='settings';await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
    const profile=document.querySelector('#profile-form');profile.querySelector('[name=name]').value='Updated name';await profile.onsubmit({preventDefault(){},target:profile});assert.equal(document.querySelector('.account-name').textContent,'Updated name');
    location.hash='';await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
    document.querySelector('[data-action=start][data-mode=practice]').click();await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
    const copy=document.querySelector('[name=copyContent]'),previous=document.querySelector('[name=previous]');copy.checked=true;copy.onchange({target:copy});
    assert.equal(previous.required,true);assert.equal(previous.querySelectorAll('optgroup[label="Past events"] option').length,12);assert.equal(previous.querySelector('[value="example:panel"]'),null);
    previous.querySelector('[value="archive:94"]').selected=true;previous.onchange();
    assert.equal(document.querySelector('[name=template][value=fireside]').checked,true);
    assert.equal(document.querySelector('#previous-summary a').getAttribute('href'),'https://www.impatient.health/webinars/webinar94/');
    const copyForm=document.querySelector('#new-webinar-form');await copyForm.onsubmit({preventDefault(){},target:copyForm});await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
    assert.equal(created.data.template,'fireside');assert.equal(created.data.date,'');assert.equal(created.data.speakers[0].name,'Erin Mistry');assert.equal(created.data.questions.length,0);assert.equal(created.number,null);
  }finally{for(const [key,value]of Object.entries(original))value===undefined?delete globalThis[key]:globalThis[key]=value;env.DB.sqlite.close();}
});
