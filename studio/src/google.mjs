import {HttpError,safeFetch,parseJson,text,assertOK} from './util.mjs';
import {assetBytes} from './assets.mjs';
import {settings,setSetting} from './store.mjs';
export async function googleToken(env){const s=await settings(env),refresh=s.googleRefresh||s['googleRefresh:'+env.GOOGLE_USER_EMAIL];if(!s.googleClient||!s.googleSecret||!refresh)throw new HttpError(503,'An administrator needs to connect Google once for the team in Settings.');const r=await safeFetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({client_id:s.googleClient,client_secret:s.googleSecret,refresh_token:refresh,grant_type:'refresh_token'})});const j=await parseJson(r);if(!r.ok||!j.access_token)throw new HttpError(502,'The team’s Google connection needs attention. An administrator can reconnect it in Settings. Your saved work is safe.');return j.access_token;}
export async function google(env,url,method='GET',data){const r=await safeFetch(url,{method,headers:{authorization:'Bearer '+await googleToken(env),'content-type':'application/json'},body:data?JSON.stringify(data):undefined});await assertOK(r,'Google');return parseJson(r);}
export async function documentText(env,url){
 const match=String(url).match(/^https:\/\/docs\.google\.com\/document\/d\/([\w-]+)/);if(!match)throw new HttpError(400,'Paste a Google Docs link.');
 const s=await settings(env),connected=s.googleRefresh||s['googleRefresh:'+env.GOOGLE_USER_EMAIL];
 if(connected){try{const j=await google(env,'https://docs.googleapis.com/v1/documents/'+match[1]+'?includeTabsContent=true');const read=items=>(items||[]).flatMap(x=>x.paragraph?(x.paragraph.elements||[]).map(y=>y.textRun?.content||''):x.table?x.table.tableRows.flatMap(r=>r.tableCells.flatMap(c=>read(c.content))):[]).join('');const tabs=arr=>(arr||[]).map(t=>read(t.documentTab?.body?.content)+tabs(t.childTabs)).join('\n');return read(j.body?.content)+tabs(j.tabs);}catch(error){if(error.status===429)throw error;}}
 // Public exports don't use the chat connector or require access to a private account.
 let target=new URL('https://docs.google.com/document/d/'+match[1]+'/export?format=txt');
 for(let i=0;i<4;i++){
  const r=await safeFetch(target.href,{redirect:'manual'});
  if([301,302,303,307,308].includes(r.status)){const next=new URL(r.headers.get('location'),target);if(next.protocol!=='https:'||!(next.hostname==='docs.google.com'||next.hostname.endsWith('.googleusercontent.com')))break;target=next;continue;}
  if(r.ok&&(r.headers.get('content-type')||'').includes('text/plain'))return new TextDecoder().decode(await assetBytes(r,300000));break;
 }
 throw new HttpError(403,connected?'The connected Google account can’t read this document. Check its sharing settings, or paste the copy below.':'This document needs a Google sign-in. Connect Google to read private documents, or paste the copy below. Public Google Docs links can be read without connecting.');
}
export async function createDoc(env,title,content){const d=await google(env,'https://docs.googleapis.com/v1/documents','POST',{title});await google(env,'https://docs.googleapis.com/v1/documents/'+d.documentId+':batchUpdate','POST',{requests:[{insertText:{location:{index:1},text:content}}]});return 'https://docs.google.com/document/d/'+d.documentId+'/edit';}
export async function createSheet(env,title,rows,{id,parent}={}){
 let spreadsheetId=id;if(!spreadsheetId){const d=await google(env,'https://sheets.googleapis.com/v4/spreadsheets','POST',{properties:{title},sheets:[{properties:{title:'Links',gridProperties:{frozenRowCount:5}}}]});spreadsheetId=d.spreadsheetId;if(parent){await google(env,'https://www.googleapis.com/drive/v3/files/'+spreadsheetId+'?supportsAllDrives=true&addParents='+encodeURIComponent(parent),'PATCH',{});}}
 await google(env,'https://sheets.googleapis.com/v4/spreadsheets/'+spreadsheetId+'/values/Links:clear','POST',{});
 await google(env,'https://sheets.googleapis.com/v4/spreadsheets/'+spreadsheetId+'/values/Links!A1?valueInputOption=RAW','PUT',{range:'Links!A1',majorDimension:'ROWS',values:rows});return 'https://docs.google.com/spreadsheets/d/'+spreadsheetId+'/edit';
}
export const GOOGLE_SCOPES=['https://www.googleapis.com/auth/documents','https://www.googleapis.com/auth/presentations','https://www.googleapis.com/auth/spreadsheets','https://www.googleapis.com/auth/drive'];
export async function youtubeSession(env,meta,size){const token=await googleToken(env);const r=await safeFetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json','x-upload-content-type':'video/mp4','x-upload-content-length':String(size)},body:JSON.stringify({snippet:{title:text(meta.title,100),description:text(meta.description,5000),categoryId:'27'},status:{privacyStatus:'private',selfDeclaredMadeForKids:false}})});await assertOK(r,'YouTube');const url=r.headers.get('location');if(!url||new URL(url).hostname!=='www.googleapis.com')throw new HttpError(502,'YouTube did not return a valid upload destination.');return url;}
