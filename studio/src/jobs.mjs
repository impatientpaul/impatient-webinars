import {WorkflowEntrypoint} from 'cloudflare:workers';
import {HttpError,now,seal} from './util.mjs';
import {getWebinar,updateWebinar,artifact,jobResult} from './store.mjs';
import {generate,transcribe} from './ai.mjs';
import {webinarLock} from './lifecycle.mjs';
import {publish,publishPractice} from './github.mjs';
import {reports} from './zoom.mjs';
import {fileRecord} from './files.mjs';
import {reportStats} from './report.mjs';
import {runProduction} from './production-jobs.mjs';
import {coreEnvironment} from './image-store.mjs';
export async function enqueue(env,j){if(!env.JOBS){await jobResult(env,j.id,'failed',null,'Background processing is not connected.',0);throw new HttpError(503,'Background processing is not connected.');}try{await env.JOBS.create({id:j.id,params:{jobId:j.id}});}catch(e){await jobResult(env,j.id,'failed',null,'The background task could not be started.',0);throw e;}}
export class StudioWorkflow extends WorkflowEntrypoint{async run(event,step){const id=event.payload.jobId;try{await step.do('Run requested webinar step',{retries:{limit:0,delay:'1 second'},timeout:'15 minutes'},async()=>{const j=await this.env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first();if(!j)throw new Error('Job not found');j.input=JSON.parse(j.input);await jobResult(this.env,id,'running',null,null,5);const env={...coreEnvironment(this.env),GOOGLE_USER_EMAIL:j.input.actor},w=await getWebinar(env,j.webinar_id);let result;
if(['prep-draft','prep-final','poll-draft','audience-load','event-report'].includes(j.type))result=await runProduction(env,w,j.type,j.input);
else if(['questions','import','topics','prep'].includes(j.type)){result=await generate(env,w,j.type,j.input);if(j.type==='topics'){const current=await getWebinar(env,w.id);if(!current.data.topics.length&&current.data.copy===w.data.copy){current.data.topics=result.topics;try{await updateWebinar(env,current);}catch(e){if(e.status!==409)throw e;}}}}
else if(j.type==='publish'||j.type==='publish-practice')result=await webinarLock(env,w.id,async()=>{
 const current=await getWebinar(env,w.id);
 return (j.type==='publish'?publish:publishPractice)(env,current,j.input.origin,j.input.actor);
});
else if(j.type==='transcript'){const f=await fileRecord(env,j.input.fileId);const object=await env.FILES.get(f.key);result={text:await transcribe(env,new File([await object.arrayBuffer()],f.name,{type:f.mime}))};}
else if(j.type==='report'){const raw=await reports(env,w);const stats={...reportStats(raw,w.zoom_session_id,w.data),generated_at:now()};result={stats,...await generate(env,w,'report',{stats,notes:j.input.notes})};await artifact(env,w.id,'report-data',{encrypted:await seal(raw,env.SETTINGS_KEY)});}
else throw new Error('Unknown job type');await artifact(env,w.id,j.type,result);await jobResult(env,id,'complete',result);return {complete:true};});}catch(e){await step.do('Record failure',{retries:{limit:2,delay:'2 seconds'}},()=>jobResult(this.env,id,'failed',null,e.message,0));}}}
