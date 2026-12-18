import {google} from './google.mjs';
import {copyFile} from './google-materials.mjs';
import {MATERIAL_TEMPLATES,registrationChart} from './materials.mjs';
import {plain,HttpError,hash,uid} from './util.mjs';
import {dateLabels} from './domain.mjs';
const api='https://slides.googleapis.com/v1/presentations/';
const layout='g358ae836ddf_0_170',welcome='g358ae836ddf_0_1';
const shape=(id,page,x,y,width,height)=>({createShape:{objectId:id,shapeType:'TEXT_BOX',elementProperties:{pageObjectId:page,size:{width:{magnitude:width,unit:'PT'},height:{magnitude:height,unit:'PT'}},transform:{scaleX:1,scaleY:1,translateX:x,translateY:y,unit:'PT'}}}});
function textBox(requests,page,id,text,x,y,width,height,size=18,{bold=false,white=false}={}){requests.push(shape(id,page,x,y,width,height),{insertText:{objectId:id,text:String(text||' ')}},{updateTextStyle:{objectId:id,textRange:{type:'ALL'},style:{fontFamily:'Arial',fontSize:{magnitude:size,unit:'PT'},bold,foregroundColor:{opaqueColor:{rgbColor:white?{red:1,green:1,blue:1}:{}}}},fields:'fontFamily,fontSize,bold,foregroundColor'}},{updateParagraphStyle:{objectId:id,textRange:{type:'ALL'},style:{spaceAbove:{magnitude:0,unit:'PT'},spaceBelow:{magnitude:3,unit:'PT'},lineSpacing:110},fields:'spaceAbove,spaceBelow,lineSpacing'}});}
export function deckRequests(presentation,w,p,imageURLs={}){
 const requests=[],pages=[],prefix='ws_'+uid().replace(/-/g,'').slice(0,10),notes=[];
 // Retain the authentic welcome artwork and reference master/logo. Other source
 // slides contain rasterised old event text and must never survive into a new deck.
 for(const slide of presentation.slides||[])if(slide.objectId!==welcome)requests.push({deleteObject:{objectId:slide.objectId}});
 let n=0;const page=title=>{const id=prefix+'_'+(++n);pages.push(id);requests.push({createSlide:{objectId:id,slideLayoutReference:{layoutId:layout}}});const size=title.length>130?14:title.length>90?16:20;textBox(requests,id,id+'_h',title,25,32,670,60,size,{bold:true,white:true});return id;};
 const d=w.data,labels=dateLabels(d.start);let id=page(labels.date);textBox(requests,id,id+'_title',plain(d.title),35,125,650,125,32,{bold:true});textBox(requests,id,id+'_sub',d.tagline,35,260,650,70,19);textBox(requests,id,id+'_date',labels.times,35,350,650,30,16);
 const portrait=(id,key,x,y,width,height)=>{if(imageURLs[key])requests.push({createImage:{objectId:id+'_img_'+key.replace(/\W/g,'_'),url:imageURLs[key],elementProperties:{pageObjectId:id,size:{width:{magnitude:width,unit:'PT'},height:{magnitude:height,unit:'PT'}},transform:{scaleX:1,scaleY:1,translateX:x,translateY:y,unit:'PT'}}}});};
 id=page('YOUR HOST');portrait(id,'host',445,112,235,210);textBox(requests,id,id+'_name',d.host.name,35,145,380,50,28,{bold:true});textBox(requests,id,id+'_role',d.host.title+'\n'+d.host.company,35,205,370,70,20);textBox(requests,id,id+'_disclaimer','All hosts and panellists are speaking in a personal capacity and are not necessarily representing the views of their organisation.',35,337,650,45,11);
 const speakers=()=>{const id=page(d.template==='fireside'?'YOUR SPEAKERS':'OUR PANELLISTS'),gap=18,width=(650-gap*(d.speakers.length-1))/d.speakers.length;d.speakers.forEach((s,i)=>{const x=35+i*(width+gap);portrait(id,'speaker'+i,x,120,width,155);textBox(requests,id,id+'_name'+i,s.name,x,282,width,42,d.speakers.length>3?16:18,{bold:true});textBox(requests,id,id+'_role'+i,s.title+'\n'+s.company,x,330,width,60,12);});return id;};speakers();
 for(const q of d.questions){const chart=registrationChart(p.sourceSummary,q.title);id=page(q.title);
  if(!chart){textBox(requests,id,id+'_pending','Registration results will appear here once they’ve been loaded.',35,150,650,70,22);textBox(requests,id,id+'_hint','Load the registration report before exporting the final slide deck. No percentages have been assumed.',35,250,650,70,16);continue;}
  const rowHeight=Math.min(50,235/chart.answers.length);chart.answers.forEach((a,i)=>{const y=120+i*rowHeight;textBox(requests,id,id+'_label'+i,a.label,30,y,320,rowHeight,13);const bar=id+'_bar'+i;requests.push({createShape:{objectId:bar,shapeType:'RECTANGLE',elementProperties:{pageObjectId:id,size:{width:{magnitude:Math.max(1,260*a.percent/100),unit:'PT'},height:{magnitude:20,unit:'PT'}},transform:{scaleX:1,scaleY:1,translateX:355,translateY:y+3,unit:'PT'}}}},{updateShapeProperties:{objectId:bar,shapeProperties:{shapeBackgroundFill:{solidFill:{color:{rgbColor:{green:0.8157,blue:0.9294}}}},outline:{propertyState:'NOT_RENDERED'}},fields:'shapeBackgroundFill,outline'}});textBox(requests,id,id+'_value'+i,`${a.percent}% (${a.count})`,620,y,80,24,12);});textBox(requests,id,id+'_denom',`${chart.sample?'FICTIONAL TEST DATA · ':''}${chart.answered} answers · ${chart.missing} missing · Percentages are of those who answered.`,30,365,660,25,11);
 }
 speakers();id=page('THANK YOU');textBox(requests,id,id+'_close','Thank you for joining the conversation.',35,145,650,80,30,{bold:true});textBox(requests,id,id+'_url','impatient.health',35,280,650,50,22);
 return {requests,pages,notes};
}
export async function slideImageURL(env,url,origin){
 if(!url)return '';if(url.startsWith('/api/files/')){const file=url.split('/').at(-1),expires=Date.now()+600000,token=await hash(env.SETTINGS_KEY+':slide-image:'+file+':'+expires);return origin+'/api/slide-image/'+file+'?expires='+expires+'&token='+token;}
 if(url.startsWith('/'))return origin+url.replace('erin-enhanced.png','erin-enhanced.jpg');
 const parsed=new URL(url);if(parsed.protocol!=='https:')throw new HttpError(400,'A speaker image needs an HTTPS link.');return url;
}
export async function writeDeck(env,w,p,parent,origin,existingId,onCreated){
 const id=existingId||(await copyFile(env,MATERIAL_TEMPLATES.slides,plain(w.data.title)+' — webinar slides',parent)).id;if(!existingId&&onCreated)await onCreated(id);
 const presentation=await google(env,api+id);if(!presentation.layouts?.some(x=>x.objectId===layout)||!presentation.slides?.some(x=>x.objectId===welcome))throw new HttpError(409,'This deck no longer has the original template layout. Its contents haven’t been replaced.');
 const images={host:await slideImageURL(env,w.data.host.image,origin)};for(let i=0;i<w.data.speakers.length;i++)images['speaker'+i]=await slideImageURL(env,w.data.speakers[i].image,origin);
 const {requests,pages}=deckRequests(presentation,w,p,images);await google(env,api+id+':batchUpdate','POST',{writeControl:{requiredRevisionId:presentation.revisionId},requests});
 const saved=await google(env,api+id);if(saved.slides.length!==pages.length+1)throw new HttpError(502,'The exported slide count could not be verified.');
 return {id,url:'https://docs.google.com/presentation/d/'+id+'/edit'};
}
