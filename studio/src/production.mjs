import {HttpError,now,text,esc,plain} from './util.mjs';

export async function production(env,id){
  const row=await env.DB.prepare('SELECT * FROM production WHERE webinar_id=?').bind(id).first();
  return row?{data:JSON.parse(row.data),revision:row.revision,updated_at:row.updated_at}:{data:{},revision:0};
}
export async function saveProduction(env,id,patch,revision){
  const current=await production(env,id);
  if(revision!==undefined&&revision!==current.revision)throw new HttpError(409,'Someone saved changes to this webinar. Reload before saving yours.');
  if('polls' in patch&&JSON.stringify(patch.polls)!==JSON.stringify(current.data.polls)&&current.data.pollSync?.state==='verified')patch={...patch,pollSync:{...current.data.pollSync,state:'changed'}};
  const data={...current.data,...patch};if(JSON.stringify(data)===JSON.stringify(current.data))return current;
  const result=current.revision?await env.DB.prepare('UPDATE production SET data=?,revision=revision+1,updated_at=? WHERE webinar_id=? AND revision=?').bind(JSON.stringify(data),now(),id,current.revision).run():await env.DB.prepare('INSERT OR IGNORE INTO production(webinar_id,data,updated_at) VALUES(?,?,?)').bind(id,JSON.stringify(data),now()).run();
  if(!result.meta.changes)throw new HttpError(409,'This webinar changed while you were saving. Reload and try again.');
  return production(env,id);
}
export function productionInput(input){
  const out={};
  for(const key of ['prepNotes','finalNotes','pollNotes','reportNotes','clientName','clientFolder'])if(key in input){const max=key==='clientName'?180:key==='clientFolder'?2000:60000;if(typeof input[key]!=='string'||input[key].length>max)throw new HttpError(400,'These notes are too long. Keep the key decisions and discussion points.');out[key]=text(input[key],max);}
  if('recordingUrl' in input){const value=text(input.recordingUrl,2000);if(value&&!/^https:\/\/(?:www\.)?(?:youtube\.com\/watch\?|youtu\.be\/|vimeo\.com\/)/.test(value))throw new HttpError(400,'Use a YouTube or Vimeo recording link.');out.recordingUrl=value;}
  if('polls' in input){if(!Array.isArray(input.polls)||input.polls.length>10)throw new HttpError(400,'Use up to ten polls.');out.polls=input.polls.map(p=>({title:text(p.title,64),question:text(p.question,255),answers:Array.isArray(p.answers)?p.answers.slice(0,10).map(x=>text(x,255)):[],anonymous:p.anonymous!==false,type:p.type==='multiple'?'multiple':'single',cue:text(p.cue,500)}));}
  return out;
}
export function validatePolls(items){
  if(!Array.isArray(items)||!items.length||items.length>10)throw new HttpError(400,'Add between one and ten polls.');
  const seen=new Set();return items.map(p=>{
    const title=text(p.title,65),question=text(p.question,256),answers=(p.answers||[]).map(x=>text(x,256));
    if(!title||title.length>64||seen.has(title.toLowerCase()))throw new HttpError(400,'Give each poll a different title of up to 64 characters.');seen.add(title.toLowerCase());
    if(!question||question.length>255||answers.length<2||answers.length>10||answers.some(a=>!a||a.length>255)||new Set(answers).size!==answers.length)throw new HttpError(400,'Each poll needs a question and 2–10 different answers, each up to 255 characters.');
    return {title,question,answers,anonymous:p.anonymous!==false,type:p.type==='multiple'?'multiple':'single',cue:text(p.cue,500)};
  });
}
export function validatePack(pack,duration){
  if(!pack||!Array.isArray(pack.agenda)||!Array.isArray(pack.slides)||!pack.facilitatorGuide)throw new HttpError(502,'The session pack was incomplete. Your previous version is safe.');
  const total=pack.agenda.reduce((n,a)=>n+Number(a.minutes||0),0);
  if(pack.agenda.some(a=>!a.section||!Number.isFinite(a.minutes)||a.minutes<=0)||Math.abs(total-duration)>.1)throw new HttpError(502,'The draft timings don’t add up to the webinar duration. Please generate it again. Your previous version is safe.');
  if(pack.slides.length>16||pack.slides.some(s=>!s.title||!Array.isArray(s.body)))throw new HttpError(502,'The slide outline was incomplete. Please try again.');
  return {...pack,totalMinutes:total};
}
export function presentationSlides(pack,polls=[]){
 const base=pack.slides.filter(s=>!polls.length||!/\bpoll\b/i.test(s.title)),at=new Map();
 for(const poll of polls){
  const cue=(poll.cue||'').toLowerCase(),words=cue.match(/[a-z]{4,}/g)||[];let index=Math.max(1,Math.floor(base.length/2)),score=0;
  base.forEach((s,i)=>{const hits=words.filter(word=>!['before','after','section','conversation'].includes(word)&&s.title.toLowerCase().includes(word)).length;if(hits>score){score=hits;index=i+(/\bafter\b/.test(cue)?1:0);}});
  if(!score&&/opening|start|introduction/.test(cue))index=1;
  if(!score&&/closing|close|final|end/.test(cue))index=Math.max(1,base.length-1);
  index=Math.min(index,base.length);if(!at.has(index))at.set(index,[]);
  at.get(index).push({title:poll.question,body:poll.answers,notes:poll.title+'. '+poll.cue});
 }
 return base.flatMap((s,i)=>[...(at.get(i)||[]),s]).concat(at.get(base.length)||[]);
}
