import {HttpError,now} from './util.mjs';
import {zoom,eventPath} from './zoom.mjs';
import {production,saveProduction,validatePolls} from './production.mjs';
const same=(actual,p)=>actual.title===p.title&&actual.status==='active'&&actual.anonymous===p.anonymous&&actual.poll_type===1&&actual.questions?.length===1&&actual.questions[0].name===p.question&&actual.questions[0].type===p.type&&JSON.stringify(actual.questions[0].answers)===JSON.stringify(p.answers);
export async function syncPolls(env,w,approved,call=zoom){
 if(!approved)throw new HttpError(400,'Review the polls and tick the confirmation before adding them to Zoom.');
 if(!w.zoom_session_id)throw new HttpError(409,'Set up Zoom and open registration before adding polls.');
 const p=await production(env,w.id),wanted=validatePolls(p.data.polls),path=eventPath(w.zoom_event_id)+'/sessions/'+encodeURIComponent(w.zoom_session_id)+'/polls';
 let before;try{before=await call(env,path);}catch(e){
  const scopes=[...new Set(String(e.message||'').match(/\bzoom_events:[a-z_:]+/g)||[])];
  const code=/^\d{1,10}$/.test(String(e.zoomCode))?String(e.zoomCode):'unknown';
  const status=Number.isInteger(e.upstreamStatus)?e.upstreamStatus:'unknown';
  throw new HttpError(502,(scopes.length?'The Zoom connection is missing permission to read polls. Ask the account administrator to enable '+scopes.join(' or ')+'.':'The polls couldn’t be read from Zoom (HTTP '+status+', code '+code+').')+' Your saved questions are safe.');
 }
 const existing=before.polls||[],known=p.data.pollSync?.ids||{},prepared=wanted.map(x=>{
  const matching=existing.filter(y=>y.id===known[x.title]||y.title===x.title);
  if(matching.length>1||matching.length===1&&!known[x.title]&&!same(matching[0],x))throw new HttpError(409,'Zoom already has a different poll called “'+x.title+'”. Rename your draft to keep both.');
  return {...x,id:matching[0]?.id};
 });
 if(p.data.pollSync?.state==='sending'&&Date.now()-Date.parse(p.data.pollSync.at)<90000)throw new HttpError(409,'The polls are still being checked. Wait a moment and try again.');
 if(p.data.pollSync?.state==='uncertain'&&prepared.some(x=>!x.id))throw new HttpError(409,'Zoom hasn’t confirmed the previous upload. Check its poll list before trying again.');
 const confirmed=prepared.every(x=>x.id&&existing.some(y=>y.id===x.id&&same(y,x)));
 if(!confirmed){
  await saveProduction(env,w.id,{pollSync:{state:'sending',at:now(),ids:known}},p.revision);
  const ids=new Set(prepared.map(x=>x.id).filter(Boolean));
  try{await call(env,path,'PUT',{polls:[...existing.filter(x=>!ids.has(x.id)),...prepared.map(x=>({...(x.id?{id:x.id}:{}),title:x.title,anonymous:x.anonymous,poll_type:1,status:'active',questions:[{name:x.question,type:x.type,answers:x.answers,answer_required:true}]}))]});}
  catch(e){await saveProduction(env,w.id,{pollSync:{state:'uncertain',at:now(),ids:known}});throw new HttpError(502,'Zoom didn’t confirm the poll upload. Your drafts are safe. Check again before retrying.');}
 }
 const actual=await call(env,path),ids={};for(const x of wanted){const matches=(actual.polls||[]).filter(y=>same(y,x));if(matches.length!==1)throw new HttpError(502,'Zoom’s saved polls don’t match the draft yet. Nothing has been marked as verified.');ids[x.title]=matches[0].id;}
 const latest=await production(env,w.id);if(JSON.stringify(latest.data.polls)!==JSON.stringify(wanted)){await saveProduction(env,w.id,{pollSync:{state:'changed',at:now(),ids}});throw new HttpError(409,'The draft changed while Zoom was saving. The earlier version is in Zoom; review and upload your latest version.');}
 await saveProduction(env,w.id,{pollSync:{state:'verified',at:now(),ids}},latest.revision);return {verified:true,count:wanted.length};
}
