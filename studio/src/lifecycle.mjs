import {HttpError,now,uid,hash,audit} from './util.mjs';
import {validateData,zoomQuestions,subject} from './domain.mjs';
import {getWebinar,updateWebinar} from './store.mjs';
import {zoom,eventPath,register,verifyRegistration} from './zoom.mjs';
import {questionPayload,questionsMatch} from './zoom-questions.mjs';

export const registrationDefinition=d=>JSON.stringify({questions:d.questions,consent:d.consent,required:d.consentRequired});
export const eventDefinition=w=>({name:subject(w),description:w.data.tagline,timezone:w.data.timezone,calendar:[{start_time:w.data.start,end_time:new Date(Date.parse(w.data.start)+w.data.duration*60000).toISOString()}]});
export async function webinarLock(env,id,fn){
 const token=uid(),expires=Date.now()+180000;
 const claim=await env.DB.prepare('INSERT INTO webinar_operations(webinar_id,token,expires) VALUES(?,?,?) ON CONFLICT(webinar_id) DO UPDATE SET token=excluded.token,expires=excluded.expires WHERE webinar_operations.expires<?').bind(id,token,expires,Date.now()).run();
 if(!claim.meta.changes)throw new HttpError(409,'Another update is running for this webinar. Wait a moment and try again.');
 try{return await fn();}finally{await env.DB.prepare('DELETE FROM webinar_operations WHERE webinar_id=? AND token=?').bind(id,token).run();}
}
export async function editWebinar(env,id,raw,revision,who){return webinarLock(env,id,async()=>{
 const w=await getWebinar(env,id);if(w.deleted_at)throw new HttpError(410,'This webinar has been removed.');
 if(revision!==undefined&&revision!==w.revision)throw new HttpError(409,'This webinar changed in another tab. Reload before saving.');
 const previous=validateData(w.data),next=validateData(raw);if(w.zoom_event_id&&next.registrationMode!==previous.registrationMode)throw new HttpError(409,'This webinar already has a Zoom event. Create a new draft to use a different registration platform.');if(JSON.stringify(previous)===JSON.stringify(next))return w;
 const changedRegistration=registrationDefinition(previous)!==registrationDefinition(next);
 const eventChanged=['title','tagline','date','timezone','duration'].some(k=>previous[k]!==next[k]);
 if(w.zoom_event_id&&(changedRegistration||eventChanged)){
  // Validate only the affected fields; an unfinished replacement photo never locks editing.
  if(eventChanged){if(!next.title||!next.start)throw new HttpError(400,'Keep a title and date for the scheduled webinar.');if(Date.parse(next.start)<Date.now()+600000&&next.start!==previous.start)throw new HttpError(400,'Choose a future start time.');}
  if(next.questions.some(q=>!q.title||q.options.length<2))throw new HttpError(400,'Complete the questions, or remove the ones you don’t need.');
  const path=eventPath(w.zoom_event_id);
  if(eventChanged){const wanted=eventDefinition({...w,data:next});await zoom(env,path,'PATCH',wanted);const actual=await zoom(env,path);if(actual.name!==wanted.name||actual.timezone!==wanted.timezone||['start_time','end_time'].some(k=>Date.parse(actual.calendar?.[0]?.[k])!==Date.parse(wanted.calendar[0][k])))throw new HttpError(502,'The webinar was updated, but its saved details couldn’t be verified. Try saving again; the existing event will be reused.');}
  if(changedRegistration){
   const existing=await zoom(env,path+'/questions'),owned=new Set([...previous.questions.map(q=>q.title),previous.consent]),wanted=zoomQuestions(next);
   for(const q of wanted.custom_questions){const old=(existing.custom_questions||[]).find(x=>x.title===q.title);if(old?.question_id)q.question_id=old.question_id;}
   const external=(existing.custom_questions||[]).filter(q=>!owned.has(q.title)&&!wanted.custom_questions.some(x=>x.title===q.title));
   if(external.some(q=>q.required))throw new HttpError(409,'There is another required question in Zoom that isn’t on this form. It needs to be added to the form before saving.');
   wanted.custom_questions.push(...external);await zoom(env,path+'/questions','PUT',questionPayload(wanted));if(!questionsMatch(wanted,await zoom(env,path+'/questions')))throw new HttpError(502,'The saved registration questions couldn’t be verified. Save again to recheck the same event.');
  }
 }
 const meta=Object.fromEntries(['webinarId','registrationTest','emailConfirmed','testRegistration','externalChecked'].filter(k=>w.data[k]!==undefined).map(k=>[k,w.data[k]]));
 if(previous.registrationUrl!==next.registrationUrl||eventChanged||previous.registrationMode!==next.registrationMode)delete meta.externalChecked;if(changedRegistration){delete meta.registrationTest;delete meta.emailConfirmed;}
 w.data={...next,...meta};const saved=await updateWebinar(env,w);await audit(env,who,id,'webinar_edited',{event_updated:!!w.zoom_event_id&&eventChanged,questions_updated:!!w.zoom_event_id&&changedRegistration});return saved;
});}
export async function removeWebinar(env,id,input,who){return webinarLock(env,id,async()=>{
 const w=await getWebinar(env,id);if(input.confirm!==id)throw new HttpError(400,'Confirm which webinar you want to delete.');
 const active=await env.DB.prepare("SELECT id FROM jobs WHERE webinar_id=? AND status IN ('queued','running') LIMIT 1").bind(id).first();if(active)throw new HttpError(409,'Wait for the current task to finish before deleting this webinar.');
 if(input.deleteZoom&&w.zoom_event_id){
  const owned=await env.DB.prepare('SELECT event_id FROM zoom_creation WHERE webinar_id=?').bind(id).first();if(owned?.event_id!==w.zoom_event_id)throw new HttpError(409,'This Zoom event wasn’t created here. It hasn’t been deleted.');
  let exists=true;try{await zoom(env,eventPath(w.zoom_event_id));}catch(e){if(e.upstreamStatus===404)exists=false;else throw e;}
  try{if(exists)await zoom(env,eventPath(w.zoom_event_id),'DELETE');}catch(e){if(/does not contain scopes|invalid scope/i.test(e.message))throw new HttpError(403,'Zoom has not granted permission to delete events. Your webinar is still saved here. Enable event deletion on the Impatient Webinar Studio Zoom app, or hide this item and manage it later from Hidden webinars.');if(e.upstreamStatus!==404)throw e;}
  try{await zoom(env,eventPath(w.zoom_event_id));throw new HttpError(409,'Zoom still lists the event. Nothing has been removed from your saved list.');}catch(e){if(e.upstreamStatus!==404)throw e;}
 }
 await env.DB.prepare('UPDATE webinars SET deleted_at=?,status=CASE WHEN ? THEN ? ELSE status END,revision=revision+1 WHERE id=?').bind(now(),input.deleteZoom?1:0,'closed',id).run();
 await audit(env,who,id,'webinar_removed',{zoom_deleted:!!input.deleteZoom,number:w.number});return {removed:true,zoom_deleted:!!input.deleteZoom};
});}
export async function automaticRegistration(env,id,user){return webinarLock(env,id,async()=>{
 let w=await getWebinar(env,id);if(w.deleted_at)throw new HttpError(410,'This webinar has been removed.');
 const email=user.email.toLowerCase(),h=await hash(w.id+':'+email);
 const existing=await env.DB.prepare('SELECT * FROM registrations WHERE webinar_id=? AND email_hash=?').bind(w.id,h).first();
 const ownTest=w.data.testRegistration?.createdHere&&!w.data.testRegistration.removed&&w.data.testRegistration.email===email&&w.data.testRegistration.ticketId===existing?.ticket_id&&w.data.testRegistration.registrationId===existing?.id;
 if(existing?.status==='confirmed'&&!ownTest)throw new HttpError(409,'You’re already registered. Use “Check my registration”, or test with a different team login. Your existing registration won’t be deleted.');
 if(existing?.status==='confirmed'&&ownTest&&!w.data.registrationTest)throw new HttpError(409,'Remove your earlier test registration using the button below, then send a new test with the updated questions.');
 const input={first_name:'Test',last_name:user.name||'Registration',email,organization:'Impatient Health — test',job_title:'Registration check',country:'GB',answers:Object.fromEntries(w.data.questions.map(q=>[q.field,q.options[0]])),marketing_consent:'Yes',tracking:{partner:'RegistrationTest',source:'RegistrationTest',utm_source:'RegistrationTest',utm_medium:'test'}};
 const result=await register(env,w,input,{practiceEmail:email});
 const row=await env.DB.prepare('SELECT * FROM registrations WHERE webinar_id=? AND email_hash=?').bind(w.id,h).first();
 // Mark only tickets with the exact external ID created by this application, never imported tickets.
 const ticket=await zoom(env,eventPath(w.zoom_event_id)+'/tickets/'+encodeURIComponent(row.ticket_id));
 if(ticket.external_ticket_id===row.id){w=await getWebinar(env,id);w.data.testRegistration={email,ticketId:row.ticket_id,registrationId:row.id,createdHere:true,at:now()};await updateWebinar(env,w);}
 const check=await verifyRegistration(env,await getWebinar(env,id),email);await audit(env,email,id,'automatic_registration_verified');return {...check,...result};
});}
export async function removeTestRegistration(env,id,user){return webinarLock(env,id,async()=>{
 const w=await getWebinar(env,id),test=w.data.testRegistration;
 if(!test?.createdHere||test.removed||test.email!==user.email.toLowerCase())throw new HttpError(409,'There isn’t an automatic test registration from your account to remove.');
 const row=await env.DB.prepare('SELECT * FROM registrations WHERE id=? AND webinar_id=? AND ticket_id=?').bind(test.registrationId,w.id,test.ticketId).first();if(!row)throw new HttpError(409,'The test registration could not be matched. Nothing was deleted.');
 const path=eventPath(w.zoom_event_id)+'/tickets/'+encodeURIComponent(test.ticketId);
 try{const ticket=await zoom(env,path);if(ticket.email?.toLowerCase()!==test.email||ticket.external_ticket_id!==row.id)throw new HttpError(409,'The ticket does not match the test registration. Nothing was deleted.');await zoom(env,path,'DELETE');}catch(e){if(e.upstreamStatus!==404)throw e;}
 try{const ticket=await zoom(env,path);if(!['cancelled','canceled','deleted'].includes(String(ticket.status).toLowerCase()))throw new HttpError(409,'Zoom hasn’t confirmed removal yet. Please check again shortly.');}catch(e){if(e.upstreamStatus!==404)throw e;}
 await env.DB.prepare('DELETE FROM registrations WHERE id=? AND webinar_id=? AND ticket_id=?').bind(row.id,w.id,test.ticketId).run();w.data.testRegistration={...test,removed:now()};await updateWebinar(env,w);await audit(env,user.email,id,'test_registration_removed',{registration_id:row.id});return {removed:true};
});}

export async function restoreWebinar(env,id,who){await env.DB.prepare('UPDATE webinars SET deleted_at=NULL,revision=revision+1 WHERE id=?').bind(id).run();await audit(env,who,id,'webinar_restored');return getWebinar(env,id);}
