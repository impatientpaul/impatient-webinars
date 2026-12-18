import {materialsPreview} from './materials.mjs';
import {eventFolder,writeMaterialDoc} from './google-materials.mjs';
import {DOCUMENT_TEMPLATE_VERSION} from './document-template.mjs';
import {writeDeck} from './google-deck.mjs';
import {webinarLock} from './lifecycle.mjs';
import {HttpError,json,seal,unseal,esc,plain,audit,hash} from './util.mjs';
import {production,saveProduction,productionInput} from './production.mjs';
import {sampleAudience,importAudience,analyseAudience,audienceCSV} from './audience.mjs';
import {syncPolls} from './poll-sync.mjs';
import {newJob,settings} from './store.mjs';
import {enqueue} from './jobs.mjs';
import {createDoc} from './google.mjs';
export const publicProduction=p=>({...p,data:{...p.data,encryptedSource:undefined,sourceLoaded:!!p.data.encryptedSource}});
export async function productionRoute(req,env,w,action,input,user){
 const method=req.method,url=new URL(req.url),p=await production(env,w.id);
 if(action==='production'&&method==='GET')return json(publicProduction(p));
 if(action==='production'&&method==='PATCH')return json(publicProduction(await saveProduction(env,w.id,productionInput(input.data||{}),input.revision)));
 if(action==='production/run'&&method==='POST'){
  if(!['prep-draft','prep-final','poll-draft','audience-load','event-report'].includes(input.type))throw new HttpError(400,'Choose a production stage.');
  if(input.source==='sample'&&w.mode!=='practice')throw new HttpError(400,'Sample data is only available in test webinars.');
  const j=await newJob(env,w.id,input.type,{source:['zoom','sample'].includes(input.source)?input.source:'saved',actor:user.email});await enqueue(env,j);await audit(env,user.email,w.id,'production_started',{stage:input.type});return json(j,202);
 }
 if(action==='production/import'&&method==='POST'){
  if(input.sample&&w.mode!=='practice')throw new HttpError(400,'Sample data is only available in test webinars.');
  const source=input.sample?sampleAudience(w.data):importAudience(input,w.data),analysis=analyseAudience(source,w.data);
  if(new TextEncoder().encode(JSON.stringify(source)).length>1000000)throw new HttpError(400,'These exports are too large to save together. Remove unused columns or use smaller exports.');
  await saveProduction(env,w.id,{encryptedSource:await seal(source,env.SETTINGS_KEY),sourceSummary:analysis.stats,report:null});return json({stats:analysis.stats});
 }
 if(action==='production/polls-sync'&&method==='POST'){const result=await syncPolls(env,w,input.reviewed===true);await audit(env,user.email,w.id,'polls_verified',{count:result.count});return json(result);}
 if(action==='production/audience.csv'&&method==='GET'){
  if(!p.data.encryptedSource)throw new HttpError(404,'Load your report data first.');
  const source=await unseal(p.data.encryptedSource,env.SETTINGS_KEY),{rows}=analyseAudience(source,w.data),segment=url.searchParams.get('segment')||'all';
  return new Response(audienceCSV(rows,w.data,segment),{headers:{'content-type':'text/csv; charset=utf-8','content-disposition':`attachment; filename="webinar-${segment}.csv"`,'cache-control':'private, no-store'}});
 }
 if(action==='production/materials'&&method==='GET'){
  const kind=['agenda','facilitator'].includes(url.searchParams.get('kind'))?url.searchParams.get('kind'):'agenda';
  return new Response(materialsPreview(w,url.searchParams.get('stage')==='draft'?{...p.data,finalPack:null}:p.data,kind),{headers:{'content-type':'text/html; charset=utf-8','cache-control':'private, no-store'}});
 }
 if(action==='production/google-export'&&method==='POST')return webinarLock(env,w.id,async()=>{
  const agendaOnly=input.scope==='agenda',pack=agendaOnly?p.data.draftPack:(p.data.finalPack||p.data.draftPack);const materialData=agendaOnly?{...p.data,finalPack:null}:p.data;if(!pack)throw new HttpError(400,'Draft the agenda first.');
  const s=await settings(env);if(!s.googleRefresh&&!s['googleRefresh:'+user.email])throw new HttpError(409,'The team’s Google connection needs to be set up before files can be saved to Drive. The document previews are available here meanwhile.');
  const fingerprint=await hash(JSON.stringify({scope:agendaOnly?'agenda':'pack',templateVersion:DOCUMENT_TEMPLATE_VERSION,pack,polls:p.data.polls||[],brief:w.data,stats:p.data.sourceSummary}));
  if(p.data.googleFiles?.fingerprint===fingerprint)return json(p.data.googleFiles);
  const parent=await eventFolder(env,w,p.data),files={...(p.data.googleFiles||{}),folderId:parent,folder:'https://drive.google.com/drive/folders/'+parent};
  const persist=()=>saveProduction(env,w.id,{googleFiles:files});await persist();
  files.versions={...(files.versions||{})};
  for(const kind of (agendaOnly?['agenda']:['agenda','facilitator'])){const current=(files.versions[kind]||files.templateVersion)===DOCUMENT_TEMPLATE_VERSION;const result=await writeMaterialDoc(env,w,materialData,kind,parent,current?files[kind+'Id']:undefined,async id=>{files[kind+'Id']=id;files.versions[kind]=DOCUMENT_TEMPLATE_VERSION;await persist();});files[kind]=result.url;files.versions[kind]=DOCUMENT_TEMPLATE_VERSION;await persist();}
  delete files.polls;delete files.pollsId;files.templateVersion=DOCUMENT_TEMPLATE_VERSION;
  if(agendaOnly){files.fingerprint=fingerprint;await persist();return json(files);}
  const deck=await writeDeck(env,w,p.data,parent,url.origin,files.slidesId,async id=>{files.slidesId=id;await persist();});files.slides=deck.url;files.fingerprint=fingerprint;await persist();return json(files);
 });
 if(action==='production/report'&&method==='GET'){
  const r=p.data.report;if(!r)throw new HttpError(404,'Create the report first.');
  const body=`<h1>${esc(plain(w.data.title))}</h1>${r.stats.sample?'<p><strong>Fictional sample report. For testing only.</strong></p>':''}<p>${r.provisional?'Provisional: no discussion notes or transcript supplied.':''}</p><h2>Results</h2><p>${r.stats.unique_registration_emails} unique registrants · ${r.stats.webinar_session_attendance.attended} attended · ${r.stats.webinar_session_attendance.absent} did not attend · ${r.stats.webinar_session_attendance.unknown} unknown</p><p>${esc(r.summary)}</p><ul>${r.findings.map(x=>'<li>'+esc(x)+'</li>').join('')}</ul><h2>Definitions and limitations</h2><ul>${[...r.stats.definitions,...r.stats.issues,...r.issues].map(x=>'<li>'+esc(x)+'</li>').join('')}</ul>`;
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Webinar report</title><style>body{max-width:900px;padding:45px;margin:auto;color:#111;background:white;font:18px/1.65 Helvetica,Arial,sans-serif}h1{line-height:1.2}button{padding:12px;background:#00d0ed;border:0}@media print{button{display:none}}</style><button onclick="print()">Print or save PDF</button>${body}</html>`,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'private, no-store'}});
 }
 throw new HttpError(404,'That production step could not be found.');
}
