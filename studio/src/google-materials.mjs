import {google} from './google.mjs';
import {HttpError,plain,uid} from './util.mjs';
import {materialBlocks,MATERIAL_TEMPLATES} from './materials.mjs';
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
export async function updateDoc(env,id,blocks){
 const original=await google(env,docs+id+'?includeTabsContent=true'),tab=original.tabs?.[0]?.documentTab,tabId=original.tabs?.[0]?.tabProperties?.tabId;
 if(!tab||!tabId)throw new HttpError(502,'Google did not return the document tab.');
 const end=tab.body.content.at(-1).endIndex;const requests=[];if(end>2)requests.push({deleteContentRange:{range:{startIndex:1,endIndex:end-1,tabId}}});
 let content='',ranges=[],tables=[];for(const b of blocks){if(b.table){const marker='__TABLE_'+uid()+'__';tables.push({marker,rows:b.table});content+=marker+'\n';}else{const start=content.length+1;content+=b.text+'\n';ranges.push({start,end:content.length+1,style:b.style});}}
 requests.push({insertText:{location:{index:1,tabId},text:content}},{updateTextStyle:{range:{startIndex:1,endIndex:content.length+1,tabId},textStyle:{weightedFontFamily:{fontFamily:'Arial'},fontSize:{magnitude:12,unit:'PT'},bold:false,italic:false,foregroundColor:{color:{rgbColor:{}}}},fields:'weightedFontFamily,fontSize,bold,italic,foregroundColor'}},{updateParagraphStyle:{range:{startIndex:1,endIndex:content.length+1,tabId},paragraphStyle:{spaceAbove:{magnitude:0,unit:'PT'},spaceBelow:{magnitude:8,unit:'PT'},lineSpacing:115},fields:'spaceAbove,spaceBelow,lineSpacing'}});
 for(const r of ranges){if(r.end<=r.start)continue;const range={startIndex:r.start,endIndex:r.end,tabId};if(['title','heading','subheading'].includes(r.style))requests.push({updateTextStyle:{range,textStyle:{bold:true,fontSize:{magnitude:r.style==='title'?16:r.style==='heading'?14:12,unit:'PT'}},fields:'bold,fontSize'}},{updateParagraphStyle:{range,paragraphStyle:{keepWithNext:true,spaceAbove:{magnitude:r.style==='heading'?14:6,unit:'PT'}},fields:'keepWithNext,spaceAbove'}});if(r.style==='subtitle')requests.push({updateTextStyle:{range,textStyle:{italic:true},fields:'italic'}});}
 await google(env,docs+id+':batchUpdate','POST',{writeControl:{requiredRevisionId:original.revisionId},requests});
 for(const table of tables){let current=await google(env,docs+id+'?includeTabsContent=true');const item=current.tabs[0].documentTab.body.content.find(e=>e.paragraph?.elements?.some(x=>x.textRun?.content?.includes(table.marker)));if(!item)throw new HttpError(502,'The agenda table position could not be found.');
  await google(env,docs+id+':batchUpdate','POST',{writeControl:{requiredRevisionId:current.revisionId},requests:[{deleteContentRange:{range:{startIndex:item.startIndex,endIndex:item.startIndex+table.marker.length,tabId}}},{insertTable:{rows:table.rows.length,columns:3,location:{index:item.startIndex,tabId}}}]});
  current=await google(env,docs+id+'?includeTabsContent=true');const target=current.tabs[0].documentTab.body.content.find(e=>e.table&&e.startIndex>=item.startIndex);const edits=[];
  target.table.tableRows.forEach((row,ri)=>row.tableCells.forEach((cell,ci)=>{const index=cell.content.find(e=>e.paragraph).startIndex;edits.push({index,text:table.rows[ri][ci]||''});}));
  await google(env,docs+id+':batchUpdate','POST',{writeControl:{requiredRevisionId:current.revisionId},requests:edits.sort((a,b)=>b.index-a.index).map(e=>({insertText:{location:{index:e.index,tabId},text:e.text}}))});
  // Re-read after inserting text: each cell's indices have now changed.
  current=await google(env,docs+id+'?includeTabsContent=true');
  const filled=current.tabs[0].documentTab.body.content.find(e=>e.table&&e.startIndex===target.startIndex);
  const tableStartLocation={index:filled.startIndex,tabId};
  const width=(current.documentStyle?.documentSize?.width?.magnitude||595)-(current.documentStyle?.marginLeft?.magnitude||72)-(current.documentStyle?.marginRight?.magnitude||72);
  const formatting=[...[[0,82],[1,width-82-90],[2,90]].map(([column,magnitude])=>({updateTableColumnProperties:{tableStartLocation,columnIndices:[column],tableColumnProperties:{widthType:'FIXED_WIDTH',width:{magnitude,unit:'PT'}},fields:'widthType,width'}})),{pinTableHeaderRows:{tableStartLocation,pinnedHeaderRowsCount:1}}];
  filled.table.tableRows.forEach((row,ri)=>row.tableCells.forEach(cell=>{const start=cell.content.find(e=>e.paragraph).startIndex,end=cell.content.at(-1).endIndex;formatting.push({updateTextStyle:{range:{startIndex:start,endIndex:end-1,tabId},textStyle:{weightedFontFamily:{fontFamily:'Arial'},fontSize:{magnitude:11,unit:'PT'},bold:ri===0},fields:'weightedFontFamily,fontSize,bold'}},{updateParagraphStyle:{range:{startIndex:start,endIndex:end-1,tabId},paragraphStyle:{spaceAbove:{magnitude:2,unit:'PT'},spaceBelow:{magnitude:5,unit:'PT'},keepWithNext:false,lineSpacing:110},fields:'spaceAbove,spaceBelow,keepWithNext,lineSpacing'}});}));
  await google(env,docs+id+':batchUpdate','POST',{writeControl:{requiredRevisionId:current.revisionId},requests:formatting});
 }
 return {url:'https://docs.google.com/document/d/'+id+'/edit',id};
}
export async function writeMaterialDoc(env,w,p,kind,parent,existingId,onCreated){
 const label={agenda:'Agenda',facilitator:'Facilitator’s guide',polls:'Registration questions and live polls'}[kind];
 const id=existingId||(await copyFile(env,MATERIAL_TEMPLATES[kind]||MATERIAL_TEMPLATES.agenda,label+' — '+plain(w.data.title),parent)).id;
 if(!existingId&&onCreated)await onCreated(id);
 await updateDoc(env,id,materialBlocks(w,p,kind));return {id,url:'https://docs.google.com/document/d/'+id+'/edit'};
}
