import {HttpError,now,uid} from './util.mjs';
import {validateData,DEFAULT_CONSENT,TEMPLATES} from './domain.mjs';
import {exampleBrief} from './examples.mjs';
import {archiveBrief} from './archive.mjs';
import {getWebinar} from './store.mjs';

export async function createDraft(env,input,creator){
  const mode=input.mode||'practice';
  if(!['practice','live'].includes(mode))throw new HttpError(400,'Choose a test webinar or a real webinar.');
  const previous=input.fromArchive!==undefined?archiveBrief(input.fromArchive):null;
  const template=previous?.template||input.fromExample||input.template||'panel';
  if(!TEMPLATES.some(t=>t.id===template))throw new HttpError(400,'Choose one of the three templates.');
  const count=template==='panel'?3:2;
  const data=previous||(input.fromExample?exampleBrief(template):validateData({
    ...input,template,consent:input.consent||DEFAULT_CONSENT,
    speakers:input.speakers?.length?input.speakers:Array.from({length:count},()=>({})),
    questions:input.questions||[],
    host:input.host||exampleBrief(template).host
  }));
  if(input.fromExample){data.date='';delete data.start;}
  const id=uid(),at=now();
  await env.DB.prepare('INSERT INTO webinars(id,mode,status,data,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?)')
    .bind(id,mode,'draft',JSON.stringify(data),creator,at,at).run();
  return getWebinar(env,id);
}
