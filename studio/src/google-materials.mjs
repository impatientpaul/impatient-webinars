import {google} from './google.mjs';
import {HttpError,plain} from './util.mjs';
import {MATERIAL_TEMPLATES} from './materials.mjs';
import {documentRequests,templateStructure,tableResizeRequests,paragraphText} from './document-template.mjs';
const drive='https://www.googleapis.com/drive/v3/files',docs='https://docs.googleapis.com/v1/documents/';
export function folderId(value){return String(value||'').match(/(?:folders\/|^)([\w-]{10,})(?:[?/#]|$)/)?.[1]||null;}
const quote=s=>String(s).replace(/\\/g,'\\\\').replace(/'/g,"\\'");
export async function eventFolder(env,w,p){
 if(p.googleFiles?.folderId)return p.googleFiles.folderId;
 const parent=folderId(p.clientFolder);if(!parent)throw new HttpError(400,'Add the client’s Google Drive folder link in Draft agenda. The event folder will be created inside it.');
 const check=await google(env,drive+'/'+parent+'?supportsAllDrives=true&fields=id,mimeType,name');if(check.mimeType!=='application/vnd.google-apps.folder')throw new HttpError(400,'Choose a Google Drive folder for the client.');
 const name=(w.mode==='practice'?'TEST — ':'')+(w.data.date?.slice(0,10)||'Date to confirm')+' — '+plain(w.data.title);
 const query="'"+quote(parent)+"' in parents and trashed=false and mimeType='application/vnd.google-apps.folder' and name='"+quote(name)+"'";
 const found=await google(env,drive+'?supportsAllDrives=true&includeItemsFromAllDrives=true&q='+encodeURIComponent(query)+'&fields=files(id,name)');
 if(found.files?.length>1)throw new HttpError(409,'There are two event folders with that name. Choose the exact event folder before exporting.');
 if(found.files?.length===1)return found.files[0].id;
 return (await google(env,drive+'?supportsAllDrives=true','POST',{name,mimeType:'application/vnd.google-apps.folder',parents:[parent]})).id;
}
export async function copyFile(env,id,name,parent){return google(env,drive+'/'+id+'/copy?supportsAllDrives=true','POST',{name,parents:[parent]});}
export async function updateDoc(env,id,source,w,p,kind){
 let current=await google(env,docs+id+'?includeTabsContent=true');
 const pack=p.finalPack||p.draftPack,resize=tableResizeRequests(current,kind,pack.agenda.length);
 if(resize.length){await google(env,docs+id+':batchUpdate','POST',{writeControl:{requiredRevisionId:current.revisionId},requests:resize});current=await google(env,docs+id+'?includeTabsContent=true');}
 const {requests,landing}=documentRequests(current,source,w,p,kind);
 if(requests.length)await google(env,docs+id+':batchUpdate','POST',{writeControl:{requiredRevisionId:current.revisionId},requests});
 const saved=await google(env,docs+id+'?includeTabsContent=true'),s=templateStructure(saved,kind);
 const remaining=documentRequests(saved,source,w,p,kind).requests;
 if(remaining.length||paragraphText(s.title).trim()!==plain(w.data.title)||s.table.table.tableRows.length!==pack.agenda.length+3)throw new HttpError(502,'The document update could not be verified. Please check the saved file.');
 if(kind==='agenda'&&landing){const text=paragraphText(s.landing),at=text.indexOf('here');if(at>=0)await google(env,docs+id+':batchUpdate','POST',{writeControl:{requiredRevisionId:saved.revisionId},requests:[{updateTextStyle:{range:{startIndex:s.landing.startIndex+at,endIndex:s.landing.startIndex+at+4,tabId:s.tab.tabId},textStyle:{link:{url:landing}},fields:'link'}}]});}
 return {url:'https://docs.google.com/document/d/'+id+'/edit',id};
}
export async function writeMaterialDoc(env,w,p,kind,parent,existingId,onCreated){
 if(!['agenda','facilitator'].includes(kind))throw new HttpError(400,'Polls are included in the agenda and facilitator’s guide.');
 const label=kind==='agenda'?'Agenda':'Facilitator’s guide';
 const source=await google(env,docs+MATERIAL_TEMPLATES[kind]+'?includeTabsContent=true');
 templateStructure(source,kind);
 const id=existingId||(await copyFile(env,MATERIAL_TEMPLATES[kind],(w.mode==='practice'?'TEST — ':'')+label+' — '+plain(w.data.title),parent)).id;
 if(!existingId&&onCreated)await onCreated(id);
 return updateDoc(env,id,source,w,p,kind);
}
