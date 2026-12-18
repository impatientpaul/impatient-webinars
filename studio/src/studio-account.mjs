import {HttpError} from './util.mjs';
import {settings} from './store.mjs';
import {TEMPLATES} from './domain.mjs';

export async function clientSession(env,user){
  const s=user?await settings(env):{};const sharedGoogle=!!(s.googleClient&&s.googleSecret&&s.googleRefresh);
  if(user&&!s.googleRefresh&&s['googleRefresh:'+user.email])s.googleRefresh=s['googleRefresh:'+user.email];
  return {user,setup:!(await env.DB.prepare('SELECT email FROM users LIMIT 1').first()),templates:TEMPLATES,
    google:{shared:sharedGoogle,email:sharedGoogle?s.googleConnection?.email||'':'',connectedAt:sharedGoogle?s.googleConnection?.connectedAt||null:null},
    features:{copySuggestions:!!user&&!!(s.openaiKey||env.AI),documentImport:!!(s.googleClient&&s.googleSecret&&s.googleRefresh),
      googleConnect:!!(s.googleClient&&s.googleSecret),trackingSheets:!!s.googleRefresh,googleExport:!!(s.googleClient&&s.googleSecret&&s.googleRefresh),zoom:!!(s.zoomAccount&&s.zoomClient&&s.zoomSecret&&s.zoomHub),publishing:!!s.githubToken}};
}

export async function updateProfile(env,user,input){
  const name=typeof input.name==='string'?input.name.trim():'';
  if(!name||name.length>100)throw new HttpError(400,'Enter your name using 100 characters or fewer.');
  const result=await env.DB.prepare('UPDATE users SET name=? WHERE email=? AND disabled=0').bind(name,user.email).run();
  if(result.meta.changes!==1)throw new HttpError(401,'Please sign in again.');
  return {...user,name};
}
