import {HttpError,uid,hash,seal,unseal,now,safeFetch,parseJson} from './util.mjs';
import {settings,setSetting} from './store.mjs';
import {GOOGLE_SCOPES} from './google.mjs';

const cookieName='__Host-studio-google';
const cookie=(value,maxAge)=>`${cookieName}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
const admin=user=>{if(user?.role!=='admin')throw new HttpError(403,'Only an administrator can connect the team’s Google account.');};
export const googleCallback=origin=>origin+'/api/google/callback';

export async function googleConnection(env){
 const s=await settings(env),info=s.googleConnection||{};
 return {configured:!!(s.googleClient&&s.googleSecret),connected:!!(s.googleClient&&s.googleSecret&&s.googleRefresh),
  email:info.email||'',name:info.name||'',connectedAt:info.connectedAt||null};
}

export function googleClientDetails(input,origin){
 let parsed;try{parsed=typeof input==='string'?JSON.parse(input):input;}catch{throw new HttpError(400,'Choose the JSON file downloaded from your Google web application.');}
 const web=parsed?.web;
 if(!web||typeof web.client_id!=='string'||!/^[-\w.]+\.apps\.googleusercontent\.com$/.test(web.client_id)||typeof web.client_secret!=='string'||web.client_secret.length<12)
  throw new HttpError(400,'Choose a Google OAuth client JSON file for a Web application.');
 if(!Array.isArray(web.redirect_uris)||!web.redirect_uris.includes(googleCallback(origin)))
  throw new HttpError(400,'Add '+googleCallback(origin)+' as an authorised redirect URI in Google, then download the JSON again.');
 return {client: web.client_id,secret:web.client_secret};
}

export async function configureGoogle(env,user,input,origin){
 admin(user);const next=googleClientDetails(input,origin),s=await settings(env);
 const statements=[['googleClient',next.client],['googleSecret',next.secret]];
 const writes=[];for(const [key,value]of statements)writes.push(env.DB.prepare('INSERT INTO settings VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at').bind(key,await seal(value,env.SETTINGS_KEY),now()));
 if(s.googleClient&&s.googleClient!==next.client)writes.push(env.DB.prepare("DELETE FROM settings WHERE key='googleRefresh' OR key='googleConnection' OR key LIKE 'googleRefresh:%' OR key LIKE 'oauth:%'"));
 await env.DB.batch(writes);return googleConnection(env);
}

export async function startGoogleConnection(env,user,origin){
 admin(user);const s=await settings(env);
 if(!s.googleClient||!s.googleSecret)throw new HttpError(400,'Complete the one-time Google setup in Settings first.');
 const state=uid(),browserToken=uid()+uid();
 await setSetting(env,'oauth:'+state,{expires:Date.now()+600000,email:user.email,browserHash:await hash(browserToken),clientHash:await hash(s.googleClient)});
 const u=new URL('https://accounts.google.com/o/oauth2/v2/auth');
 u.search=new URLSearchParams({client_id:s.googleClient,redirect_uri:googleCallback(origin),response_type:'code',scope:GOOGLE_SCOPES.join(' '),access_type:'offline',prompt:'consent',state});
 return {url:u.href,cookie:cookie(browserToken,600)};
}

export async function finishGoogleConnection(req,env){
 const url=new URL(req.url),q=url.searchParams;
 const id=q.get('state');if(!id||!/^[\w-]{36}$/.test(id))throw new HttpError(403,'Google sign-in expired. Start it again in Settings.');
 const stored=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind('oauth:'+id).first();
 const state=stored?await unseal(stored.value,env.SETTINGS_KEY):null;
 const browserToken=(req.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='))?.slice(cookieName.length+1);
 if(!state||state.expires<Date.now()||!browserToken||await hash(browserToken)!==state.browserHash)throw new HttpError(403,'Return to Settings and start Google sign-in again in this browser.');
 const owner=await env.DB.prepare("SELECT email FROM users WHERE email=? AND role='admin' AND disabled=0").bind(state.email).first();
 if(!owner)throw new HttpError(403,'An active administrator must connect Google.');
 const s=await settings(env);if(await hash(s.googleClient||'')!==state.clientHash)throw new HttpError(409,'The Google settings changed. Start the connection again.');
 const claimed=await env.DB.prepare('DELETE FROM settings WHERE key=? AND value=?').bind('oauth:'+id,stored.value).run();
 if(claimed.meta.changes!==1)throw new HttpError(403,'This Google sign-in link has already been used.');
 if(q.has('error'))return {outcome:'cancelled',cookie:cookie('',0)};
 const r=await safeFetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({client_id:s.googleClient,client_secret:s.googleSecret,code:q.get('code')||'',grant_type:'authorization_code',redirect_uri:googleCallback(url.origin)})});
 const j=await parseJson(r);
 if(!r.ok||!j.refresh_token||!j.access_token)throw new HttpError(502,'Google did not grant ongoing access. Reconnect in Settings and approve access to Drive, Docs, Slides and Sheets.');
 const scopes=new Set(String(j.scope||'').split(' '));
 if(!scopes.has('https://www.googleapis.com/auth/drive'))throw new HttpError(403,'Google Drive access wasn’t approved. Reconnect and allow access to the existing files and folders.');
 const profileResponse=await safeFetch('https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress)',{headers:{authorization:'Bearer '+j.access_token}});
 const profile=await parseJson(profileResponse);
 if(!profileResponse.ok||!profile.user?.emailAddress)throw new HttpError(502,'Google sign-in succeeded, but Drive couldn’t be checked. Enable the Google Drive API in the app’s Google project, then reconnect.');
 const entries=[['googleRefresh',j.refresh_token],['googleConnection',{email:profile.user.emailAddress,name:profile.user.displayName||'',connectedAt:now(),connectedBy:state.email,scopes:[...scopes]}]];
 const writes=[];for(const [key,value]of entries)writes.push(env.DB.prepare('INSERT INTO settings VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at').bind(key,await seal(value,env.SETTINGS_KEY),now()));
 await env.DB.batch(writes);
 return {outcome:'connected',email:profile.user.emailAddress,actor:state.email,cookie:cookie('',0)};
}
