import test from 'node:test';
import assert from 'node:assert/strict';
import {database,brief,webinar} from './helpers.mjs';
import {validateData,zoomQuestions} from '../src/domain.mjs';
import {getWebinar,updateWebinar} from '../src/store.mjs';
import {editWebinar} from '../src/lifecycle.mjs';
import {publish} from '../src/github.mjs';
import {register,verifyRegistration} from '../src/zoom.mjs';
import {guestStatus,testGuestStatus,confirmLaunch,preflight,eventDefinition} from '../src/zoom-launch.mjs';

const email='tester@example.com';
const link='https://events.zoom.us/ejl/private-test';
const input={first_name:'Test',last_name:'Person',email,organization:'Test',job_title:'Tester',country:'GB',
 answers:{q1:'For',q2:'Against'},marketing_consent:'Yes',tracking:{partner:'Impatient'}};
const envFor=()=>({DB:database(),SETTINGS_KEY:'mock',ZOOM_ACCOUNT_ID:crypto.randomUUID(),ZOOM_CLIENT_ID:'synthetic',ZOOM_CLIENT_SECRET:'secret'});
async function fixture(){
 const env=envFor();
 let w=await webinar(env,validateData(brief),'live');
 w.status='registration-ready';
 w.zoom_session_id='session';
 w.data.webinarId=1234;
 w.data.registrationTest={guest:true,email,ticketId:'test-id',questions:true,consent:true,tracking:true};
 w=await updateWebinar(env,w);
 const evidence={lobbyPage:'https://events.zoom.us/e/zess/build/test-event/lobby/configuration',
  lobbyText:brief.copy.replace(/\n+/g,' '),nativeGuest:true,signedOut:true,revision:w.revision};
 const api={'':{...eventDefinition(w),status:'PUBLISHED'},'/sessions':{sessions:[{type:2,session_id:'session',webinar_id:1234}]},
 '/questions':zoomQuestions(w.data),'/ticket_types':{ticket_types:[{ticket_type_id:w.zoom_ticket_id,free:true}]}};
 return {env,w,api,evidence};
}

test('an event description or a correct title alone cannot clear a stale lobby, wrong URL or missing guest check',async()=>{
 const {env,w,evidence}=await fixture();
 for(const patch of [{lobbyText:'Oncology marketing'},{lobbyText:w.data.tagline},{lobbyText:''},{lobbyPage:evidence.lobbyPage.replace('test-event','past-event')},
   {nativeGuest:false},{signedOut:false},{revision:0}])
  await assert.rejects(()=>confirmLaunch(env,w,{...evidence,...patch},email),e=>e.status===409);
 await assert.rejects(()=>confirmLaunch(env,w,evidence,'another@example.com'),/own guest/);
 await assert.rejects(()=>publish(env,w,'https://studio.example.org',email),/Verify your test registration/);
 assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM publication_reservations').first()).n,0);
 assert.equal((await getWebinar(env,w.id)).data.launchCheck,undefined);
});

test('new mismatch revokes old launch evidence, and ordinary copy edits invalidate it too',async()=>{
 const {env,w,evidence,api}=await fixture();
 const checked=await confirmLaunch(env,w,evidence,email);
 await preflight(checked,path=>api[path]);
 await assert.rejects(()=>confirmLaunch(env,checked,{...evidence,revision:checked.revision,lobbyText:'Wrong webinar'},email),/differs/);
 const cleared=await getWebinar(env,w.id);
 assert.equal(cleared.data.launchCheck,undefined);
 const ok=await confirmLaunch(env,cleared,{...evidence,revision:cleared.revision},email);
 const edited=await editWebinar(env,w.id,{...ok.data,copy:'New webinar body'},ok.revision,email);
 assert.equal(edited.data.emailConfirmed,undefined);
 assert.equal(edited.data.launchCheck,undefined);
 assert.ok(edited.data.registrationTest.guest);
});

test('expiry, wrong session, wrong schedule, stale description, ticket and form drift block a verified launch',async()=>{
 const {env,w,evidence,api}=await fixture();
 const checked=await confirmLaunch(env,w,evidence,email);
 for(const mutate of [m=>m[''].description='Another event',m=>m[''].calendar[0].start_time='2030-06-12T12:00Z',
  m=>m[''].status='DRAFT',m=>m['/sessions'].sessions.push(m['/sessions'].sessions[0]),m=>m['/sessions'].sessions[0].webinar_id=5678,
  m=>m['/sessions'].sessions[0].type=0,m=>m['/questions'].custom_questions.pop(),m=>m['/ticket_types'].ticket_types=[]]){
  const changed=structuredClone(api);mutate(changed);await assert.rejects(()=>preflight(checked,path=>changed[path]),e=>e.status===409);
 }
 for(const mutate of [x=>x.data.copy='Edited',x=>x.zoom_event_id='cloned',x=>x.data.registrationTest.ticketId='other',
   x=>x.data.launchCheck.at=new Date(Date.now()-86400001).toISOString()]){
  const changed=structuredClone(checked);mutate(changed);
  await assert.rejects(()=>preflight(changed,()=>assert.fail('unexpected Zoom call')),/within 24 hours/);
 }
 await preflight({data:{registrationMode:'external'}},()=>assert.fail('External signup should not use Zoom'));
});

test('guest readback needs a personal link and affirmative evidence for this specific ticket',async()=>{
 const ticket={email,ticket_id:'123',event_join_link:link,authentication_method:'zoom_account'};
 assert.equal(guestStatus(ticket),'unverified');
 assert.equal(guestStatus({...ticket,authentication_method:'no_auth'}),'guest');
 assert.equal(guestStatus({...ticket,authentication_method:'fast_join'}),'guest');
 assert.equal(guestStatus({...ticket,fast_join:true,security_code_at_join:true}),'restricted');
 assert.equal(guestStatus({...ticket,fast_join:true,event_join_link:null}),'missing_link');
 assert.equal(guestStatus({...ticket,event_join_link:'https://zoom.us.example.org/private',fast_join:true}),'missing_link');
 const report=[{email,tickets:[{ticket_id:'123',authentication_method:'fast_join'}]}];
 assert.equal(await testGuestStatus(ticket,async()=>report),'guest');
 assert.equal(await testGuestStatus({...ticket,ticket_id:'wrong'},async()=>report),'unverified');
 assert.equal(await testGuestStatus(ticket,async()=>{throw new Error('scope unavailable');}),'unverified');
});

test('Studio sends fast_join only once and checks each new live ticket without returning links or invalidating accepted tickets',async t=>{
 const {env,w}=await fixture();
 const orig=globalThis.fetch;t.after(()=>{globalThis.fetch=orig;});
 let ticket,posts=0;const checks=[];
 const ctx={waitUntil(p){checks.push(p);}};
 globalThis.fetch=async(url,init={})=>{
  if(url.includes('/oauth/token'))return Response.json({access_token:'synthetic'});
  if(init.method==='POST'){
   posts++;const data=JSON.parse(init.body),p=data.tickets[0];
   assert.equal(p.fast_join,true);assert.equal(p.registration_needed,false);assert.equal(p.send_notification,true);
   ticket={...p,ticket_id:'original',registration_source:data.registration_source,event_join_link:link,authentication_method:'zoom_account'};
   delete ticket.fast_join;
   return Response.json({tickets:[ticket]},{status:201});
  }
  if(url.endsWith('/tickets/original'))return Response.json(ticket);
  if(url.includes('/reports/ticket_registration'))return Response.json({registrations:[]});
  return Response.json({tickets:ticket?[ticket]:[]});
 };
 w.status='published';
 assert.deepEqual(await register(env,w,input,{ctx}),{success:true});
 await Promise.all(checks);
 assert.equal(checks.length,1);
 assert.deepEqual(await register(env,w,input,{ctx}),{success:true,already_registered:true});
 assert.equal(posts,1);
 const rows=(await env.DB.prepare("SELECT details FROM audit WHERE action='guest_link_needs_check'").all()).results;
 assert.equal(rows.length,1);assert.doesNotMatch(rows[0].details,/private-test|@/);
 await assert.rejects(()=>verifyRegistration(env,w,email),/did not verify guest access/);
 assert.equal((await getWebinar(env,w.id)).data.registrationTest,undefined);
});
