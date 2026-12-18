import test from 'node:test';
import assert from 'node:assert/strict';
import {database,webinar,brief} from './helpers.mjs';
import {materialsPreview} from '../src/materials.mjs';
import {production,saveProduction,productionInput,validatePolls,validatePack,presentationSlides} from '../src/production.mjs';
import {parseCSV,importAudience,sampleAudience,fromZoom,analyseAudience,audienceCSV} from '../src/audience.mjs';
import {syncPolls} from '../src/poll-sync.mjs';
import {ask} from '../src/ai.mjs';
import {runProduction} from '../src/production-jobs.mjs';
import {seal} from '../src/util.mjs';
import {regularSessionPack,regularPollCues} from '../src/session-outline.mjs';

const definition={...brief,questions:brief.questions.map((x,i)=>({...x,field:'q'+(i+1)})),consent:'Marketing consent'};
const pack={title:brief.title,agenda:[{minutes:5,section:'Welcome',lead:'Host',purpose:'Set the question'},{minutes:45,section:'Discussion',lead:'Speakers',purpose:'Explore the evidence'},{minutes:10,section:'Audience Q&A',lead:'Host',purpose:'Answer questions'}],slides:[{title:'Welcome',body:['What evidence changes a decision?'],notes:'Introduce the panel.'}],facilitatorGuide:'Welcome. Introduce the panel. Allow ten minutes for Q&A.',questions:['What changes a decision?'],polls:[],issues:['Confirm speaker order.']};
const wirePack={...pack,facilitatorGuide:{openingScript:'Welcome to our discussion on evidence needs. We will explore how market changes affect commercial decisions and what leaders can do about them.',speakerIntroductions:'Our two speakers bring experience from pharmaceutical commercial leadership and evidence development. Please introduce yourselves.',sectionHandovers:'Let’s begin with the evidence behind a decision. Then we will consider how the organisation can respond when the market changes.',audienceQuestionCues:'We now have time for your questions. Please use the Q&A box and tell us which part of the discussion prompted your question.',closingScript:'Thank you to our speakers and to everyone who joined the discussion. That brings today’s session to a close.',producerChecklist:['Check speaker audio.'],runningLate:'If discussion runs late, shorten the next follow-up question and keep the agreed audience question time. Give the host a two-minute cue before the close.'}};
const regularContent={openingScript:'You can deliver a commercial plan perfectly and still lose market share. Today we will look at the evidence behind the decisions in that plan, and what a team can do when the market changes before its evidence catches up.',sections:['Evidence gaps','Changing direction','Investment decisions'].map(title=>({title,questions:['Which evidence would make you change direction?','What stops that evidence reaching the team?','How would you decide what to stop funding?']})),timingChanges:[],issues:[]};
const poll={title:'Opening vote',question:'Which way are you leaning?',answers:['For','Against','Unsure'],anonymous:true,type:'single',cue:'Before opening statements'};
const suggestedPolls={polls:Array.from({length:6},(_,i)=>({title:i===5?'Next steps':'Poll '+(i+1),question:i===5?'What will you do next?':'Question '+(i+1)+'?',answers:['Act now','Consider later','Not sure'],cue:i===5?'Before closing':'Discussion'})),issues:[]};
const wire=(p,id)=>({id,title:p.title,anonymous:p.anonymous,poll_type:1,status:'active',questions:[{name:p.question,type:p.type,answers:p.answers,answer_required:true}]});

test('the regular panel keeps three discussions, a short close and an exact total without invented speaker assignments',()=>{
 for(const duration of [15,30,45,60,90]){
  const p=regularSessionPack({data:{...definition,duration}},regularContent);
  assert.equal(p.agenda.reduce((sum,a)=>sum+a.minutes,0),duration);assert.equal(p.agenda.length,6);assert.equal(p.agenda.at(-1).minutes,2);
  assert.ok(p.agenda.slice(1,4).every(a=>a.lead==='All'&&a.purpose.split('\n').length===3));assert.ok(!p.agenda.some(a=>/poll/i.test(a.section)));
 }
 const notes='Keep the introduction to 4 minutes and the first discussion to 20 minutes.';
 const changed=regularSessionPack({data:definition},{...regularContent,timingChanges:[{slot:'introduction',minutes:4,evidence:'introduction to 4 minutes'},{slot:'part1',minutes:20,evidence:'first discussion to 20 minutes'}]},notes);
 assert.equal(changed.agenda[0].minutes,4);assert.equal(changed.agenda[1].minutes,20);assert.equal(changed.agenda.reduce((sum,a)=>sum+a.minutes,0),60);
 assert.throws(()=>regularSessionPack({data:definition},{...regularContent,timingChanges:[{slot:'close',minutes:5,evidence:'close to 5 minutes'}]},'Keep the close to 5 minutes.'),e=>e.status===502);
 assert.throws(()=>regularSessionPack({data:definition},{...regularContent,timingChanges:[{slot:'part1',minutes:20,evidence:'Invented agreement'}]},notes),e=>e.status===502);
});

test('production drafts preserve partial input, reject stale saves and never accept client-generated statistics',async()=>{
 const env={DB:database()},w=await webinar(env,definition);
 assert.equal((await production(env,w.id)).revision,0);
 await saveProduction(env,w.id,productionInput({prepNotes:'Agreed topic',polls:[{title:'Incomplete'}],report:{summary:'Fabricated'},encryptedSource:'bad'}),0);
 const p=await production(env,w.id);assert.equal(p.data.prepNotes,'Agreed topic');assert.equal(p.data.report,undefined);assert.equal(p.data.encryptedSource,undefined);
 await assert.rejects(()=>saveProduction(env,w.id,{prepNotes:'Stale'},0),e=>e.status===409);
 await saveProduction(env,w.id,{polls:[poll],pollSync:{state:'verified',ids:{'Opening vote':'one'}}});
 await saveProduction(env,w.id,productionInput({polls:[{...poll,question:'Revised question?'}]}));
 const updated=await production(env,w.id);assert.equal(updated.data.pollSync.state,'changed');assert.equal(updated.data.pollSync.ids['Opening vote'],'one');
 assert.throws(()=>validatePolls([{title:'Incomplete'}]),e=>e.status===400);env.DB.sqlite.close();
});

test('a poll upload preserves unrelated polls, verifies readback and does not resend on retry',async()=>{
 const env={DB:database()},w={...await webinar(env,definition),zoom_session_id:'session'};
 await saveProduction(env,w.id,{polls:[poll]});let saved=[wire({...poll,title:'Producer poll'},'unrelated')],writes=0;
 const call=async(_env,path,method,data)=>{assert.ok(path.endsWith('/sessions/session/polls'));if(method==='PUT'){writes++;saved=data.polls.map((p,i)=>({...p,id:p.id||'new-'+i}));}return {polls:structuredClone(saved)};};
 await assert.rejects(()=>syncPolls(env,w,false,call),e=>e.status===400);
 await syncPolls(env,w,true,call);await syncPolls(env,w,true,call);assert.equal(writes,1);assert.ok(saved.some(x=>x.id==='unrelated'));
 assert.equal((await production(env,w.id)).data.pollSync.state,'verified');env.DB.sqlite.close();
});

test('an uncertain poll write cannot create duplicates through a blind retry',async()=>{
 const env={DB:database()},w={...await webinar(env,definition),zoom_session_id:'session'};await saveProduction(env,w.id,{polls:[poll]});let writes=0;
 const call=async(_env,_path,method)=>{if(method==='PUT'){writes++;throw new Error('Lost response');}return {polls:[]};};
 await assert.rejects(()=>syncPolls(env,w,true,call),e=>e.status===502);await assert.rejects(()=>syncPolls(env,w,true,call),e=>e.status===409);assert.equal(writes,1);env.DB.sqlite.close();
});

test('conflicting existing Zoom polls are kept untouched',async()=>{
 const env={DB:database()},w={...await webinar(env,definition),zoom_session_id:'session'};await saveProduction(env,w.id,{polls:[poll]});
 await assert.rejects(()=>syncPolls(env,w,true,async(_e,_p,method)=>{assert.ok(!method);return {polls:[wire({...poll,question:'Different wording?'},'someone-elses')]};}),e=>e.status===409);env.DB.sqlite.close();
});

test('CSV imports handle quoted lines, consent uncertainty and duplicate registrations',()=>{
 const csv='Email,First name,Company,Consent\r\na@example.com,Alex,"Company, Inc",Yes\r\na@example.com,Alex,"Two\nlines",No\r\nb@example.com,Sam,Company,\r\n';
 assert.equal(parseCSV(csv)[1].Company,'Two\nlines');
 const imported=importAudience({registrationCSV:csv},definition),r=analyseAudience(imported,definition);
 assert.equal(r.stats.unique_registration_emails,2);assert.equal(r.stats.registration_records,3);assert.equal(r.stats.webinar_session_attendance.unknown,2);assert.equal(r.stats.attendance_rate,null);assert.equal(r.stats.consent.unknown,2);
 assert.equal(audienceCSV(r.rows,definition,'consented').trim().split('\r\n').length,1);
 assert.throws(()=>parseCSV('Email,Email\na,b'),e=>e.status===400);assert.throws(()=>parseCSV('Email,Name\na'),e=>e.status===400);
});

test('Zoom lobby presence does not become webinar attendance or an assumed no-show',()=>{
 const w={data:definition,zoom_event_id:'event',zoom_session_id:'main-session'};
 const raw={registration:[{email:'a@example.com'},{email:'b@example.com'},{email:'c@example.com'}],attendance:[{email:'a@example.com',session_attendance:[{session_id:'main-session',session_attendance:'attended',duration_spent_in_session:42}]},{email:'b@example.com',session_attendance:[]}],pollError:'Missing permission'};
 const r=analyseAudience(fromZoom(raw,w),definition);assert.deepEqual(r.stats.webinar_session_attendance,{attended:1,absent:0,unknown:2});assert.equal(r.stats.attendance_rate,null);assert.ok(r.stats.issues.some(x=>/poll/i.test(x)));
});

test('sample reporting has explicit denominators and exports only confirmed opt-ins',()=>{
 const r=analyseAudience(sampleAudience(definition),definition);assert.equal(r.stats.sample,true);assert.equal(r.stats.attendance_rate.percent,60);assert.equal(r.stats.registration_questions[0].denominator,5);assert.equal(r.stats.consent.yes,3);
 const exported=parseCSV(audienceCSV(r.rows,definition,'consented'));assert.equal(exported.length,3);assert.ok(exported.every(x=>x.Consent==='Yes'));
});

test('drafting rejects malformed responses and validates exact agenda timings',async()=>{
 const env={DB:database(),AI:{run:async()=>({response:'{"wrong":"shape"}'})}};
 await assert.rejects(()=>ask(env,'Test',{type:'object',properties:{summary:{type:'string'}},required:['summary']}),e=>e.status===502);
 assert.equal(validatePack(pack,60).totalMinutes,60);assert.throws(()=>validatePack(pack,45),e=>e.status===502);env.DB.sqlite.close();
});

test('generated preparation is saved without changing the landing page or invoking Zoom',async()=>{
 const env={DB:database(),AI:{run:async(_model,input)=>({response:input.response_format.json_schema.properties.polls?.minItems===5?suggestedPolls:regularContent})}},w=await webinar(env,definition);await saveProduction(env,w.id,{prepNotes:'Focus on the changing evidence.'});
 await runProduction(env,w,'prep-draft');assert.equal((await production(env,w.id)).data.draftPack.totalMinutes,60);
 assert.equal(JSON.parse((await env.DB.prepare('SELECT data FROM webinars WHERE id=?').bind(w.id).first()).data).title,definition.title);
 await runProduction(env,w,'prep-final');assert.equal((await production(env,w.id)).data.finalPack.totalMinutes,60);env.DB.sqlite.close();
});

test('report drafting receives aggregates, not attendee names, addresses or consent records',async()=>{
 let prompt='';const report={summary:'Five fictional registrants.',findings:['Three attended.'],clientEmailSubject:'Results',clientEmailBody:'Here are the results.',attendeeEmailSubject:'Thank you',attendeeEmailBody:'Thank you for attending.',absentEmailSubject:'Recording',absentEmailBody:'Here is the recording.',issues:[]};
 const env={DB:database(),SETTINGS_KEY:'synthetic-key',AI:{run:async(_model,data)=>{prompt=data.messages[1].content;return {response:report};}}},w=await webinar(env,{...definition,registrationTest:{email:'private-verification@example.com'}});
 await saveProduction(env,w.id,{encryptedSource:await seal(sampleAudience(definition),env.SETTINGS_KEY)});await runProduction(env,w,'event-report');
 assert.ok(!prompt.includes('sample1@example.com'));assert.ok(!prompt.includes('Alex'));assert.ok(!prompt.includes('private-verification@example.com'));assert.ok(prompt.includes('unique_registration_emails'));
 const p=await production(env,w.id);assert.equal(p.data.report.provisional,true);assert.equal(p.data.report.stats.sample,true);env.DB.sqlite.close();
});

test('guide preview escapes source text and includes current poll wording',()=>{
 const html=materialsPreview({data:definition},{draftPack:{...pack,guideParts:null,facilitatorGuide:'<script>bad()</script>'},polls:[poll]},'facilitator');assert.ok(!html.includes('<script>'));assert.ok(html.includes('&lt;script&gt;'));assert.ok(html.includes(poll.question));
});

test('incorrect agenda arithmetic gets one automatic correction before anything is saved',async()=>{
 let calls=0;const env={DB:database(),AI:{run:async(_model,input)=>{calls++;if(calls===1)return {response:{...wirePack,agenda:[...pack.agenda,{minutes:5,section:'Extra close',lead:'Host',purpose:'Close'}]}};assert.ok(input.messages[1].content.includes('65 minutes'));return {response:wirePack};}}},w=await webinar(env,{...definition,template:'debate'});
 await saveProduction(env,w.id,{polls:[poll]});await runProduction(env,w,'prep-draft');assert.equal(calls,2);assert.equal((await production(env,w.id)).data.draftPack.totalMinutes,60);env.DB.sqlite.close();
});

test('fictional reporting source can load in a test webinar but never in a real webinar',async()=>{
 const env={DB:database(),SETTINGS_KEY:'synthetic-key'},w=await webinar(env,definition);await runProduction(env,w,'audience-load',{source:'sample'});assert.equal((await production(env,w.id)).data.sourceSummary.sample,true);
 await assert.rejects(()=>runProduction(env,{...w,mode:'live'},'audience-load',{source:'sample'}),e=>e.status===400);env.DB.sqlite.close();
});

test('empty suggested polls are repaired once rather than accepted as a completed job',async()=>{
 let calls=0;const generated=suggestedPolls;
 const env={DB:database(),AI:{run:async()=>({response:++calls===1?{polls:[],issues:[]}:generated})}},w=await webinar(env,definition);
 await runProduction(env,w,'poll-draft');assert.equal(calls,2);assert.equal((await production(env,w.id)).data.polls.length,6);env.DB.sqlite.close();
});


test('approved polls replace placeholders and appear at their launch cues, before the close',()=>{
 const example={...pack,slides:[{title:'Introduction',body:[]},{title:'Evidence discussion',body:[]},{title:'Audience poll: old question',body:[]},{title:'Final remarks',body:[]}]};
 const result=presentationSlides(example,[{...poll,cue:'After introduction'},{...poll,title:'Closing vote',question:'Closing question?',cue:'Before final remarks'}]);
 assert.deepEqual(result.map(x=>x.title),['Introduction',poll.question,'Evidence discussion','Closing question?','Final remarks']);
});

test('an inactive poll is never marked verified after upload',async()=>{
 const env={DB:database()},w={...await webinar(env,definition),zoom_session_id:'session'};await saveProduction(env,w.id,{polls:[poll]});let saved=[];
 const call=async(_e,_p,method,data)=>{if(method==='PUT')saved=data.polls.map(x=>({...x,id:'owned-poll',status:'inactive'}));return {polls:structuredClone(saved)};};
 await assert.rejects(()=>syncPolls(env,w,true,call),e=>e.status===502);assert.notEqual((await production(env,w.id)).data.pollSync.state,'verified');env.DB.sqlite.close();
});


test('generated panel poll cues cannot invent speaker duties or production instructions',()=>{
 const pack=regularSessionPack({data:definition},regularContent);
 const items=Array.from({length:6},(_,i)=>({...poll,title:'Poll '+i,cue:i===2?'part2':"At 15:20, producer Sarah must hide the results and end the event"}));
 const result=regularPollCues(items,pack);
 assert.ok(result[0].cue.includes('introduction'));assert.equal(result[2].cue,'During Changing direction.');assert.ok(result.at(-1).cue.includes('before the closing thanks'));
 assert.ok(result.every(x=>!/15:20|Sarah|hide|end the event/.test(x.cue)));assert.deepEqual(result.map(x=>x.question),items.map(x=>x.question));
});


test('poll access errors identify missing permissions without exposing upstream text',async()=>{
 const env={DB:database()},w={...await webinar(env,definition),zoom_session_id:'session'};await saveProduction(env,w.id,{polls:[poll]});
 await assert.rejects(()=>syncPolls(env,w,true,async()=>{const e=new Error('Missing zoom_events:read:list_session_polls:admin and private unrelated text');e.zoomCode=4711;e.upstreamStatus=401;throw e;}),e=>e.message.includes('zoom_events:read:list_session_polls:admin')&&!e.message.includes('private unrelated text'));env.DB.sqlite.close();
});

test('only prep issues supported by actual call notes are shown',()=>{
 const pack=regularSessionPack({data:definition},{...regularContent,issues:[{description:'Generic approval task',evidence:'invented'},{description:'Resolve the duration conflict',evidence:'We agreed 90 minutes'}]},'We agreed 90 minutes');
 assert.deepEqual(pack.issues,['Resolve the duration conflict']);
});
