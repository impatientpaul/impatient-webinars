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
  for(const key of ['prepNotes','finalNotes','pollNotes','reportNotes','clientName'])if(key in input){const max=key==='clientName'?180:60000;if(typeof input[key]!=='string'||input[key].length>max)throw new HttpError(400,'These notes are too long. Keep the key decisions and discussion points.');out[key]=text(input[key],max);}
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
export function documentHTML(w,p,{slides=false}={}){
  const pack=p.finalPack||p.draftPack;if(!pack)throw new HttpError(404,'Create a session pack first.');
  const title=plain(w.data.title),paragraphs=s=>esc(s).replace(/\n/g,'<br>');
  const agenda='<table><thead><tr><th>Minutes</th><th>Section</th><th>Lead</th><th>Purpose</th></tr></thead><tbody>'+pack.agenda.map(a=>`<tr><td>${a.minutes}</td><td>${esc(a.section)}</td><td>${esc(a.lead)}</td><td>${esc(a.purpose)}</td></tr>`).join('')+'</tbody></table>';
  const list=slides?presentationSlides(pack,p.polls||[]):[];
  const content=slides?list.map((s,i)=>`<section class="slide"><div class="logo">impatient</div><h1>${esc(s.title)}</h1><ul>${s.body.map(x=>'<li>'+esc(x)+'</li>').join('')}</ul><div class="slide-number">${i+1} / ${list.length}</div><aside>${paragraphs(s.notes||'')}</aside></section>`).join(''):`<h1>${esc(title)}</h1><p>${p.finalPack?'Session pack':'Draft for the prep call'} · ${esc(w.data.date||'Date to confirm')} · ${w.data.duration} minutes</p><h2>Agenda</h2>${agenda}<h2>Facilitator’s guide</h2><p>${paragraphs(pack.facilitatorGuide)}</p><h2>Discussion questions</h2><ol>${(pack.questions||[]).map(x=>'<li>'+esc(x)+'</li>').join('')}</ol>${p.polls?.length?'<h2>Polls</h2>'+p.polls.map(x=>`<h3>${esc(x.title)}</h3><p>${esc(x.question)}</p><ul>${x.answers.map(a=>'<li>'+esc(a)+'</li>').join('')}</ul><p>${esc(x.cue||'')}</p>`).join(''):''}<h2>Decisions to confirm</h2><ul>${(pack.issues||[]).map(x=>'<li>'+esc(x)+'</li>').join('')||'<li>Review with the host and producer.</li>'}</ul>`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="only light"><title>${esc(title)}</title><style>*{box-sizing:border-box}body{margin:0;background:#f4f4f4;color:#080808;font:18px/1.55 Helvetica,Arial,sans-serif}main{max-width:1000px;margin:40px auto;background:white;padding:50px}h1{font-size:38px;line-height:1.15}h2{margin-top:38px}table{width:100%;border-collapse:collapse}th,td{padding:12px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}th{background:#00d0ed}li{margin:12px 0}.toolbar{padding:15px 25px;background:#080808;color:white;font:14px Arial}.toolbar button{padding:9px 15px;background:#00d0ed;border:0;margin-right:15px;cursor:pointer}.slide{position:relative;min-height:600px;aspect-ratio:16/9;padding:65px;background:#fff;border-bottom:10px solid #00d0ed;break-after:page}.slide h1{font-size:42px;max-width:85%;margin:55px 0 30px}.slide li{font-size:25px;line-height:1.4}.logo{font:italic bold 27px Georgia}.slide-number{position:absolute;right:35px;bottom:25px;font-size:14px}aside{background:#eee;margin-top:35px;padding:15px;font-size:15px}.slides{max-width:1280px;padding:0;background:none}.slides.notes-hidden aside{display:none}@media print{body{background:white}main{margin:0;padding:15px;max-width:none}.toolbar,aside{display:none}.slide{min-height:0;height:100vh;border:0}.slide h1{font-size:36px}.slide li{font-size:24px}@page{size:${slides?'landscape':'A4'};margin:12mm}}@media(max-width:700px){main{margin:0;padding:24px}.slide{padding:30px;aspect-ratio:auto;min-height:500px}.slide h1{font-size:30px}.slide li{font-size:20px}}</style><div class="toolbar"><button onclick="window.print()">Print or save PDF</button>${slides?'<button onclick="document.querySelector(\'main\').classList.toggle(\'notes-hidden\')">Show / hide speaker notes</button>':'Review this working document before sharing.'}</div><main class="${slides?'slides notes-hidden':''}">${content}</main></html>`;
}
