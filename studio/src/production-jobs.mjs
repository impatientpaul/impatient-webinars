import {HttpError,seal,unseal,now,text} from './util.mjs';
import {production,saveProduction,validatePack,validatePolls} from './production.mjs';
import {generate} from './ai.mjs';
import {reports} from './zoom.mjs';
import {fromZoom,analyseAudience,sampleAudience} from './audience.mjs';
import {researchSpeakerBios} from './speaker-bios.mjs';
import {regularPollCues} from './session-outline.mjs';
export async function runProduction(env,w,type,input={}){
 const p=await production(env,w.id);let patch,result;
 if(type==='prep-draft'||type==='prep-final'){
  const final=type==='prep-final';if(final&&!p.data.finalNotes?.trim())throw new HttpError(400,'Add the prep-call notes before creating the final pack.');
  const researched=await researchSpeakerBios(env,w);w={...w,data:{...w.data,speakers:w.data.speakers.map(s=>({...s,bio:researched.bios[s.name]?.text||s.bio||''}))}};
  const transcript=[p.data.prepNotes,final?p.data.finalNotes:'',final&&p.data.draftPack?'Earlier draft:\n'+JSON.stringify({agenda:p.data.draftPack.agenda,questions:p.data.draftPack.questions,slides:p.data.draftPack.slides}):''].filter(Boolean).join('\n\n');
  let generated=await generate(env,w,'prep',{final,transcript}),pack;
  try{pack=validatePack(generated,w.data.duration);}catch(error){
   if(error.status!==502)throw error;
   const received=generated.agenda?.reduce((n,a)=>n+Number(a.minutes||0),0);
   generated=await generate(env,w,'prep',{final,transcript,correction:'Your previous agenda totalled '+received+' minutes, but this event is '+w.data.duration+' minutes. Use the full duration exactly. Check the arithmetic. Keep introductions and closing short and put the remaining minutes into discussion. Update every timing in the guide to match. Previous agenda: '+JSON.stringify(generated.agenda)});
   pack=validatePack(generated,w.data.duration);
  }
  pack.issues=[...pack.issues,...researched.issues];patch={speakerBios:researched.bios,[final?'finalPack':'draftPack']:{...pack,created_at:now()}};
  if(!p.data.polls?.length||final){const suggested=await generate(env,w,'poll-draft',{notes:JSON.stringify({agenda:pack.agenda,currentPolls:p.data.polls||[],prepCall:final?p.data.finalNotes:'',instructions:final?'Preserve the existing question and answer wording unless the call explicitly changes them; incorporate agreed poll changes. Always recalculate launch cues against the current agenda.':'Use the approved topic and agenda.'})});const items=w.data.template==='debate'?suggested.polls:regularPollCues(suggested.polls,pack);patch.polls=validatePolls(items.map(x=>({...x,anonymous:true})));patch.pollIssues=suggested.issues;}
  result={stage:final?'final':'draft',totalMinutes:pack.totalMinutes,issues:pack.issues};
 }else if(type==='poll-draft'){
  const pack=p.data.finalPack||p.data.draftPack,generated=await generate(env,w,'poll-draft',{notes:[p.data.pollNotes,p.data.finalNotes,pack?JSON.stringify({agenda:pack.agenda,polls:pack.polls}):''].filter(Boolean).join('\n')});
  const items=w.data.template==='debate'?generated.polls:regularPollCues(generated.polls,pack),polls=validatePolls(items.map(x=>({...x,anonymous:true})));patch={polls,pollIssues:generated.issues};result={count:polls.length,issues:generated.issues};
 }else if(type==='audience-load'){
  if(input.source==='sample'&&w.mode!=='practice')throw new HttpError(400,'Sample results are only available in test webinars.');
  const source=input.source==='sample'?sampleAudience(w.data):fromZoom(await reports(env,w),w),{stats}=analyseAudience(source,w.data);
  patch={encryptedSource:await seal(source,env.SETTINGS_KEY),sourceSummary:stats,report:null};result={registrants:stats.unique_registration_emails};
 }else if(type==='event-report'){
  let source;if(input.source==='zoom')source=fromZoom(await reports(env,w),w);else if(p.data.encryptedSource)source=await unseal(p.data.encryptedSource,env.SETTINGS_KEY);else throw new HttpError(400,'Load the Zoom reports or upload your CSV exports first.');
  const {stats}=analyseAudience(source,w.data);if(!stats.unique_registration_emails)throw new HttpError(400,'No identifiable registrations were found. Check the selected data before writing the report.');
  const draft=await generate(env,w,'report',{stats,notes:p.data.reportNotes||'',recordingUrl:p.data.recordingUrl||''});
  if(stats.sample)for(const key of ['clientEmail','attendeeEmail','absentEmail']){draft[key+'Subject']='[TEST] '+draft[key+'Subject'];draft[key+'Body']='Test draft using fictional sample data.\n\n'+draft[key+'Body'];}
  patch={encryptedSource:await seal(source,env.SETTINGS_KEY),sourceSummary:stats,report:{...draft,stats,created_at:now(),provisional:!p.data.reportNotes?.trim(),recordingUrl:p.data.recordingUrl||''}};result={registrants:stats.unique_registration_emails,sample:stats.sample};
 }else throw new HttpError(400,'Choose a production stage.');
 await saveProduction(env,w.id,patch,p.revision);return result;
}
