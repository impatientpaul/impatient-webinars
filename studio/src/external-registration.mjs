import {HttpError,now,hash} from './util.mjs';
import {validateData} from './domain.mjs';
import {getWebinar,updateWebinar} from './store.mjs';
import {publicImageURL} from './assets.mjs';
export function externalURL(value){
 const u=publicImageURL(value);
 if(/(^|\.)(impatient-webinar-studio\.paulsimms\.workers\.dev)$/.test(u.hostname))throw new HttpError(400,'Use the registration form provided by the other webinar platform.');
 return u.href;
}
export async function externalDefinition(data){return hash(JSON.stringify({url:data.registrationUrl,start:data.start,title:data.title}));}
export async function confirmExternal(env,id,user){
 const w=await getWebinar(env,id);if(w.data.registrationMode!=='external')throw new HttpError(400,'This webinar uses the built-in registration form.');
 validateData(w.data,{publish:true});externalURL(w.data.registrationUrl);
 w.data.externalChecked={at:now(),by:user.email,definition:await externalDefinition(w.data)};
 return updateWebinar(env,w);
}
export async function publicationReady(w){
 if(w.deleted_at)throw new HttpError(409,'Restore this webinar before publishing it.');
 if(w.data.registrationMode==='external'){
  validateData(w.data,{publish:true});
  if(w.zoom_event_id)throw new HttpError(409,'This webinar already has a Zoom event. Keep its current registration setup or create a new draft for the other platform.');
  if(w.data.externalChecked?.definition!==await externalDefinition(w.data))throw new HttpError(409,'Open and check the external registration form, then confirm it before publishing.');
  return;
 }
 if(!w.data.registrationTest||!w.data.emailConfirmed)throw new HttpError(409,'Verify your test registration and confirm its joining email first.');
}
