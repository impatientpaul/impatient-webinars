import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from './helpers.mjs';
import {setSetting,settings} from '../src/store.mjs';
import {googleToken,documentText,GOOGLE_SCOPES} from '../src/google.mjs';
import {googleConnection,configureGoogle,startGoogleConnection,finishGoogleConnection} from '../src/google-connection.mjs';
import {clientSession} from '../src/studio-account.mjs';
import {googleSettings,googleImportHelp} from '../public/google-ui.js';

const origin='https://studio.example',owner={email:'owner@example.com',role:'admin'},editor={email:'editor@example.com',role:'editor'};
const credentials={web:{client_id:'synthetic-client.apps.googleusercontent.com',client_secret:'synthetic-google-client-secret',redirect_uris:[origin+'/api/google/callback']}};
async function fixture(){const env={DB:database(),SETTINGS_KEY:'synthetic-key'};for(const user of [owner,editor])await env.DB.prepare('INSERT INTO users VALUES(?,?,?,?,0,?)').bind(user.email,user.role,user.role,'not-a-password',new Date().toISOString()).run();return env;}
function callback(start,code='synthetic-code',cookie=start.cookie.split(';')[0]){const u=new URL(origin+'/api/google/callback');u.search=new URLSearchParams({state:new URL(start.url).searchParams.get('state'),code});return new Request(u,{headers:{cookie}});}

test('only administrators configure a web client with this app’s exact callback',async()=>{
 const env=await fixture();try{
  await assert.rejects(()=>configureGoogle(env,editor,credentials,origin),e=>e.status===403);
  await assert.rejects(()=>configureGoogle(env,owner,{installed:credentials.web},origin),/Web application/);
  await assert.rejects(()=>configureGoogle(env,owner,{web:{...credentials.web,redirect_uris:['https://other.example/api/google/callback']}},origin),/authorised redirect/);
  assert.equal((await configureGoogle(env,owner,credentials,origin)).configured,true);
  assert.equal((await googleConnection(env)).connected,false);
  const stored=await env.DB.prepare('SELECT value FROM settings').all();assert.ok(!JSON.stringify(stored).includes(credentials.web.client_secret));
  await assert.rejects(()=>startGoogleConnection(env,editor,origin),e=>e.status===403);
 }finally{env.DB.sqlite.close();}
});

test('a bound one-use Google callback preserves the account’s Drive access for every team member',async()=>{
 const env=await fixture(),original=globalThis.fetch;try{
  await configureGoogle(env,owner,credentials,origin);const start=await startGoogleConnection(env,owner,origin);
  assert.match(start.cookie,/Secure; HttpOnly; SameSite=Lax/);
  assert.equal(new URL(start.url).searchParams.get('access_type'),'offline');
  let requests=0;globalThis.fetch=async(url,init={})=>{requests++;if(String(url).includes('/token'))return Response.json({refresh_token:'synthetic-team-refresh',access_token:'synthetic-access',scope:GOOGLE_SCOPES.join(' ')});assert.match(String(url),/drive\/v3\/about/);assert.equal(init.headers.authorization,'Bearer synthetic-access');return Response.json({user:{emailAddress:'work@example.com',displayName:'Work account'}});};
  await assert.rejects(()=>finishGoogleConnection(callback(start,'code',''),env),e=>e.status===403);assert.equal(requests,0);
  const result=await finishGoogleConnection(callback(start),env);assert.equal(result.outcome,'connected');assert.equal(result.email,'work@example.com');
  await assert.rejects(()=>finishGoogleConnection(callback(start),env),e=>e.status===403);assert.equal(requests,2);
  const session=await clientSession(env,editor);assert.equal(session.features.documentImport,true);assert.equal(session.features.googleExport,true);assert.equal(session.google.shared,true);assert.equal(session.google.email,'work@example.com');assert.ok(!JSON.stringify(session).includes('synthetic'));
  await setSetting(env,'googleRefresh:'+editor.email,'synthetic-old-personal-refresh');
  globalThis.fetch=async(url,init)=>{assert.equal(init.body.get('refresh_token'),'synthetic-team-refresh');return Response.json({access_token:'synthetic-team-access'});};
  assert.equal(await googleToken({...env,GOOGLE_USER_EMAIL:editor.email}),'synthetic-team-access');
  assert.equal((await clientSession(env,null)).features.documentImport,false);
 }finally{globalThis.fetch=original;env.DB.sqlite.close();}
});

test('cancelled or incomplete Google consent does not overwrite the working team connection',async()=>{
 const env=await fixture(),original=globalThis.fetch;try{
  await configureGoogle(env,owner,credentials,origin);await setSetting(env,'googleRefresh','synthetic-working-refresh');
  const cancelled=await startGoogleConnection(env,owner,origin),req=callback(cancelled),url=new URL(req.url);url.searchParams.set('error','access_denied');
  const result=await finishGoogleConnection(new Request(url,{headers:req.headers}),env);assert.equal(result.outcome,'cancelled');
  const incomplete=await startGoogleConnection(env,owner,origin);
  globalThis.fetch=async()=>Response.json({refresh_token:'synthetic-replacement',access_token:'synthetic-access',scope:'https://www.googleapis.com/auth/documents'});
  await assert.rejects(()=>finishGoogleConnection(callback(incomplete),env),/Drive access/);
  assert.equal((await settings(env)).googleRefresh,'synthetic-working-refresh');
 }finally{globalThis.fetch=original;env.DB.sqlite.close();}
});

test('expired and disabled-administrator Google attempts cannot connect an account',async()=>{
 const env=await fixture();try{
  await configureGoogle(env,owner,credentials,origin);const start=await startGoogleConnection(env,owner,origin);
  const key='oauth:'+new URL(start.url).searchParams.get('state'),s=await settings(env);await setSetting(env,key,{...s[key],expires:0});
  await assert.rejects(()=>finishGoogleConnection(callback(start),env),e=>e.status===403);
  const another=await startGoogleConnection(env,owner,origin);await env.DB.prepare('UPDATE users SET disabled=1 WHERE email=?').bind(owner.email).run();
  await assert.rejects(()=>finishGoogleConnection(callback(another),env),e=>e.status===403);
 }finally{env.DB.sqlite.close();}
});

test('a private multi-tab document imports through the team credential without another Google login',async()=>{
 const env=await fixture(),original=globalThis.fetch;try{
  await configureGoogle(env,owner,credentials,origin);await setSetting(env,'googleRefresh','synthetic-team-refresh');
  globalThis.fetch=async(url,init={})=>{if(String(url).endsWith('/token'))return Response.json({access_token:'synthetic-access'});assert.equal(String(url),'https://docs.googleapis.com/v1/documents/privateDoc123?includeTabsContent=true');assert.equal(init.headers.authorization,'Bearer synthetic-access');return Response.json({tabs:[{documentTab:{body:{content:[{paragraph:{elements:[{textRun:{content:'Private webinar copy\n'}}]}}]}},childTabs:[{documentTab:{body:{content:[{paragraph:{elements:[{textRun:{content:'Speaker notes'}}]}}]}}}]}]});};
  const text=await documentText({...env,GOOGLE_USER_EMAIL:editor.email},'https://docs.google.com/document/d/privateDoc123/edit');assert.match(text,/Private webinar copy/);assert.match(text,/Speaker notes/);
 }finally{globalThis.fetch=original;env.DB.sqlite.close();}
});

test('colleagues see the shared connection without a second sign-in or administrator controls',()=>{
 const session={user:editor,features:{googleConnect:true,documentImport:true},google:{shared:true,email:'work@example.com'}};
 const html=googleSettings(session,origin);assert.match(html,/Connected for the team/);assert.ok(!html.includes('data-action="google-connect"'));assert.ok(!html.includes('google-client-form'));assert.ok(!html.includes('console.cloud.google.com'));assert.match(googleImportHelp(session),/team’s Google connection/);
 const adminHtml=googleSettings({...session,user:owner,features:{googleConnect:false},google:{shared:false}},origin);assert.match(adminHtml,/One-time Google setup/);assert.match(adminHtml,/Authorised redirect URI/);
});
