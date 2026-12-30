import {HttpError,plain,hash,now,audit} from './util.mjs';
import {subject,zoomQuestions} from './domain.mjs';
import {questionsMatch} from './zoom-questions.mjs';
import {updateWebinar} from './store.mjs';

const stop=message=>{throw new HttpError(409,message);};
const normalize=value=>typeof value==='string'?value.normalize('NFC').replace(/\s+/gu,' ').trim():'';
export const eventDefinition=w=>({
  name:subject(w),description:w.data.tagline,timezone:w.data.timezone,
  calendar:[{start_time:w.data.start,end_time:new Date(Date.parse(w.data.start)+w.data.duration*60000).toISOString()}]
});

export function checkEvent(w,actual){
  const expected=eventDefinition(w);
  if((actual.event_id&&actual.event_id!==w.zoom_event_id)||normalize(actual.name)!==normalize(expected.name)
    ||normalize(actual.description)!==normalize(expected.description)||actual.timezone!==expected.timezone
    ||actual.calendar?.length!==1||['start_time','end_time'].some(k=>Date.parse(actual.calendar[0][k])!==Date.parse(expected.calendar[0][k])))
    stop('Zoom’s event name, description or schedule differs from this draft. Check the event before proceeding.');
}

export function onlySession(w,actual){
  const [s]=actual.sessions||[];
  if(actual.next_page_token||actual.sessions?.length!==1||s?.type!==2||!s.session_id||!s.webinar_id
    ||(w.zoom_session_id&&s.session_id!==w.zoom_session_id)||(w.data.webinarId&&String(s.webinar_id)!==String(w.data.webinarId)))
    stop('Zoom must show one published webinar session matching this event. Check the session and try again.');
  return s;
}

// A Zoom ticket can carry a personal URL and still require sign-in. Never send
// that URL to an unauthenticated browser, log it or store it in launch evidence.
export function guestStatus(ticket){
  if(ticket.security_code_at_join===true||ticket.registration_needed===true||
    ['cancelled','canceled','deleted','revoked'].includes(String(ticket.status).toLowerCase()))return 'restricted';
  let url;
  try{url=new URL(ticket.event_join_link);}catch{return 'missing_link';}
  if(url.protocol!=='https:'||url.username||url.password||!/(^|\.)zoom\.us$/.test(url.hostname)||url.pathname==='/')return 'missing_link';
  if(ticket.fast_join===true||['fast_join','no_auth'].includes(ticket.authentication_method))return 'guest';
  return 'unverified';
}

// The ticket endpoint omits fast_join in some response schemas. The registration
// report specifies it per ticket. Only consult the existing report scope for a
// test ticket with ambiguous evidence. Do not fetch the audience on each signup.
export async function testGuestStatus(ticket,report){
  const status=guestStatus(ticket);
  if(status!=='unverified')return status;
  let rows;
  try{rows=await report();}catch{return 'unverified';}
  const matching=rows.filter(x=>x.email?.toLowerCase()===ticket.email.toLowerCase())
    .flatMap(x=>x.tickets||[]).filter(t=>t.ticket_id===ticket.ticket_id);
  return matching.length===1&&['fast_join','no_auth'].includes(matching[0].authentication_method)?'guest':'unverified';
}

const fingerprint=w=>hash(JSON.stringify({
  webinar:w.id,event:w.zoom_event_id,session:w.zoom_session_id,ticketType:w.zoom_ticket_id,
  definition:eventDefinition(w),body:plain(w.data.copy),form:zoomQuestions(w.data),test:w.data.registrationTest
}));

// Zoom Events' session description API explicitly excludes its rich-text UI.
// Compare the *observed* lobby separately. Keep the digest, never the pasted text.
// This is a signed-in browser attestation, not a remotely fetched Zoom field.
export async function confirmLaunch(env,w,input,email){
  const test=w.data.registrationTest;
  if(!test?.guest||!test.ticketId||test.email!==email.toLowerCase()||!w.zoom_session_id)
    stop('Check your own guest test registration before confirming the lobby.');
  if(input.revision!==w.revision)stop('The draft changed. Refresh before checking the lobby.');
  let error;
  const expected='https://events.zoom.us/e/zess/build/'+encodeURIComponent(w.zoom_event_id)+'/lobby/configuration';
  let page;
  try{page=new URL(input.lobbyPage);}catch{}
  if(!page||page.origin+page.pathname.replace(/\/$/,'')!==expected||page.username||page.password)
    error='Copy the address of this webinar’s Zoom lobby editor. The address does not match this event.';
  else if(!normalize(input.lobbyText)||normalize(input.lobbyText)!==normalize(plain(w.data.copy)))
    error='The lobby differs from the approved landing page. Correct “About this session” in Zoom, save, reload and compare again.';
  else if(input.nativeGuest!==true||input.signedOut!==true)
    error='Confirm native guest access and test the emailed personal link in a signed-out browser first.';
  if(error){
    if(w.data.launchCheck||w.data.emailConfirmed){
      delete w.data.launchCheck;delete w.data.emailConfirmed;await updateWebinar(env,w);
    }
    await audit(env,email,w.id,'zoom_launch_blocked');
    stop(error);
  }
  w.data.launchCheck={at:now(),by:email,signature:await fingerprint(w)};
  w.data.emailConfirmed=true;
  const saved=await updateWebinar(env,w);
  await audit(env,email,w.id,'zoom_launch_reviewed',{method:'browser',signature:w.data.launchCheck.signature});
  return saved;
}

export async function preflight(w,read){
  if(w.data.registrationMode==='external')return;
  const test=w.data.registrationTest,check=w.data.launchCheck;
  const age=Date.now()-Date.parse(check?.at);
  if(!w.zoom_event_id||!w.zoom_session_id||!w.zoom_ticket_id||!test?.guest||!test.ticketId||!w.data.emailConfirmed||
     !(age>=0&&age<=86400000)||check.signature!==await fingerprint(w))
    stop('Check the guest ticket, signed-out joining link and saved Zoom lobby for this version within 24 hours of publishing.');
  const [event,sessions,questions,types]=await Promise.all(['','/sessions','/questions','/ticket_types'].map(read));
  checkEvent(w,event);
  if(String(event.status).toUpperCase()!=='PUBLISHED')stop('The Zoom event is not published. Check registration in Zoom.');
  onlySession(w,sessions);
  const wanted=zoomQuestions(w.data);
  if(!questionsMatch(wanted,questions)||questions.custom_questions?.some(q=>q.required&&!wanted.custom_questions.some(x=>x.title===q.title)))
    stop('Zoom’s questions or consent changed. Check the registration form again.');
  if(!types.ticket_types?.some(t=>t.ticket_type_id===w.zoom_ticket_id&&(t.free===true||t.price===0||t.price==='0')))
    stop('The free ticket is no longer available. Check Zoom before publishing.');
}
