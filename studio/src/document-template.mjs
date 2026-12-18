import {HttpError,plain} from './util.mjs';
import {dateLabels} from './domain.mjs';

// These are edits to the team's native documents, not reconstructed documents.
// Fixed paragraphs, separators, headers, footers, page setup and table geometry
// remain in the copied source. Only the event-specific regions are replaced.
export const DOCUMENT_TEMPLATE_VERSION=2;
export const paragraphText=e=>(e?.paragraph?.elements||[]).map(x=>x.textRun?.content||'').join('');
export function documentTab(doc){const t=doc.tabs?.[0];return t?.documentTab?{...t.documentTab,tabId:t.tabProperties.tabId}:t;}
const nonempty=e=>paragraphText(e).trim();
const clean=s=>String(s||'').replace(/\r/g,'').replace(/\u000b/g,'\n').trim();
const zero={magnitude:0,unit:'PT'};
const pfields=['namedStyleType','alignment','lineSpacing','direction','spacingMode','spaceAbove','spaceBelow','indentFirstLine','indentStart','indentEnd','keepWithNext','keepLinesTogether','avoidWidowAndOrphan','pageBreakBefore'];
const tfields=['bold','italic','underline','strikethrough','smallCaps','backgroundColor','foregroundColor','fontSize','weightedFontFamily','baselineOffset','link'];
const pick=(x,keys)=>Object.fromEntries(keys.filter(k=>x?.[k]!==undefined).map(k=>[k,x[k]]));
export function templateStructure(doc,kind){
 const tab=documentTab(doc),content=tab?.body?.content;if(!content)throw new HttpError(502,'Google did not return the document content.');
 const ps=content.filter(e=>e.paragraph),filled=ps.filter(nonempty),find=re=>ps.find(e=>re.test(paragraphText(e).trim()));
 const s={tab,content,ps,title:filled[0],tagline:filled[1],table:content.find(e=>e.table),registration:find(/^Registration Questions/),polls:find(/^In[- ]Webinar (Poll )?Questions/i),bios:find(/^Bios\b/),agenda:find(/^Agenda\b/)};
 if(kind==='agenda')Object.assign(s,{date:find(/^Date:/),contacts:find(/^Emergency contacts/),panellists:find(/^Panelists/),landing:find(/^Landing page/),copy:find(/^Description \(from landing page\)/),end:find(/^END$/)});
 else s.checklist=find(/^1 min video intro/);
 for(const key of (kind==='agenda'?['title','tagline','date','contacts','panellists','landing','copy','agenda','table','registration','polls','bios','end']:['title','tagline','bios','checklist','agenda','table','registration','polls']))if(!s[key])throw new HttpError(409,'The '+kind+' document no longer matches the saved template. Its contents have been kept; restore the section headings before updating it.');
 return s;
}
function region(s,after,before){
 const selected=s.ps.filter(e=>e.startIndex>=after&&e.endIndex<=(before??s.content.at(-1).endIndex));
 while(selected.length&&!nonempty(selected[0]))selected.shift();
 while(selected.length&&!nonempty(selected.at(-1)))selected.pop();
 if(!selected.length)return {start:after,end:after,elements:[]};
 return {start:selected[0].startIndex,end:selected.at(-1).endIndex-1,elements:selected};
}
const one=e=>({start:e.startIndex,end:e.endIndex-1,elements:[e]});
function paragraphModel(text,prototype,extra={}){return {text:String(text??''),prototype,...extra};}
const splitLines=text=>clean(text).split('\n');
export function templateDate(start){
 const d=new Date(start);if(!Number.isFinite(d.valueOf()))return 'To confirm';const day=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',day:'numeric'}).format(d)),suffix=day%100>=11&&day%100<=13?'th':({1:'st',2:'nd',3:'rd'}[day%10]||'th');
 return day+suffix+' '+new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',month:'long',year:'numeric'}).format(d);
}
export function pollAgendaIndex(q,agenda,position=0,total=1){
 const last=agenda.length-2;
 if(Number.isInteger(q.agendaIndex))return Math.max(0,Math.min(last,q.agendaIndex));
 const cue=String(q.cue||'').toLowerCase();
 if(/opening|welcome|first poll|scene.setting|before.*discussion/.test(cue))return 0;
 if(/clos|next steps|wrap.up|end of/.test(cue))return last;
 let best=0,score=0;
 agenda.slice(1,-1).forEach((a,i)=>{const words=(a.section.toLowerCase().match(/[a-z]{4,}/g)||[]),n=words.filter(x=>cue.includes(x)).length;if(n>score){best=i+1;score=n;}});
 return score?best:Math.max(0,Math.min(last,Math.round(position*last/Math.max(1,total-1))));
}
export function pollCues(polls,agenda,index){
 const groups=[];
 polls.forEach((q,i)=>{if(pollAgendaIndex(q,agenda,i,polls.length)!==index)return;const title=q.groupTitle||q.title,number=q.displayNumber||String(i+1),group=groups.find(x=>x.title===title);if(group)group.numbers.push(number);else groups.push({title,numbers:[number]});});
 return groups.map(g=>'Poll '+g.numbers.join(' + ')+': '+g.title);
}
export const HOST_REMINDERS=['1 min video intro','Show Slides - reg questions','Yes we are recording AND live streaming','Disclaimer – people are speaking on their own behalf.','Let’s make this a dialogue. Introduce yourself in the chat window. Show us some love in the reactions!!!!','First live poll question.'];
export function agendaTable(w,p){
 const c=documentContent(w,p),host=c.d.host.name==='Paul Simms'?'Paul S':c.d.host.name,rows=[['Time','Session','Person'],['-0.15','Check In\nEveryone to log in strictly 15 mins before start\nGet warmed up / solve any technical questions / final briefing','All'],['0.00','Open ‘doors’ to webinar',host]];let minute=0,part=0;
 c.pack.agenda.forEach((a,i)=>{const end=i===c.pack.agenda.length-1,clock=i===0?'0.02':end?Math.floor(minute/60)+'.'+String(minute%60).padStart(2,'0'):Math.floor(minute/60)+':'+String(minute%60).padStart(2,'0');minute+=a.minutes;const title=i===0?'Welcome, logistics, first live poll':end?'Outro & thanks':(/^(Part \d|Audience|Q&A)/i.test(a.section)?a.section:'Part '+(++part)+'. '+a.section);rows.push([clock,[title,...(i===0||end?[]:[a.purpose,...pollCues(c.polls,c.pack.agenda,i)])].filter(Boolean).join('\n'),i===0||end?host:a.lead||'All']);});return rows;
}
function prototypes(s){
 const after=heading=>s.ps.find(e=>e.startIndex>=heading.endIndex&&nonempty(e));
 const cell=s.table.table.tableRows[4].tableCells[1].content.filter(e=>e.paragraph);
 const reg=s.ps.filter(e=>e.startIndex>s.registration.startIndex&&e.startIndex<s.polls.startIndex);
 const polls=s.ps.filter(e=>e.startIndex>s.polls.startIndex);
 const bioName=after(s.bios),bio=s.ps.find(e=>e.startIndex>=bioName.endIndex&&nonempty(e));
 return {normal:bio,body:s.copy?after(s.copy):s.ps.find(e=>e.startIndex>s.tagline.endIndex&&nonempty(e)),speaker:bioName,bullet:reg.find(e=>e.paragraph.bullet),question:reg.find(e=>/^1\./.test(nonempty(e))),pollHeading:polls.find(e=>/^Poll 1:/.test(nonempty(e))),pollQuestion:polls.find(e=>/^1[a-z]?\)/.test(nonempty(e))),pollAnswer:polls.find(e=>e.paragraph.bullet),section:cell.find(e=>/^Part /.test(nonempty(e))),prompt:cell.find(e=>e.paragraph.bullet),cue:cell.find(e=>/^Poll /.test(nonempty(e)))};
}
function speakerLine(s,proto,bullet=false,host=false){
 const text=[s.name,s.title,s.company].filter(Boolean).join(', ')+(host?' (Moderator)':'');
 const bold=[{start:0,end:s.name.length}];if(s.company){const at=text.lastIndexOf(s.company);bold.push({start:at,end:at+s.company.length});}if(host)bold.push({start:0,end:text.length});
 return paragraphModel(text,proto,{bullet,bold});
}
export function documentContent(w,p){
 const pack=p.finalPack||p.draftPack;if(!pack)throw new HttpError(400,'Draft the agenda first.');
 const d=w.data,labels=dateLabels(d.start),speakers=d.speakers.map(s=>({...s,bio:s.bio||p.speakerBios?.[s.name]?.text||''}));
 return {d,pack,speakers,date:'Date: '+templateDate(d.start)+'  | '+labels.times,landing:w.number?'https://www.impatient.health/webinars/webinar'+w.number+'/':w.practice_url||'',intro:pack.guideParts?.openingScript||pack.facilitatorGuide,polls:p.polls||[]};
}
export function templateEdits(doc,source,w,p,kind){
 const s=templateStructure(doc,kind),ref=templateStructure(source,kind),proto=prototypes(ref),c=documentContent(w,p),edits=[];
 const add=(key,range,paragraphs)=>edits.push({key,...range,paragraphs});
 add('title',one(s.title),[paragraphModel(plain(c.d.title),ref.title)]);
 add('tagline',one(s.tagline),[paragraphModel(c.d.tagline,ref.tagline)]);
 if(kind==='agenda'){
  add('date',one(s.date),[paragraphModel(c.date,ref.date)]);
  const contact=s.ps.find(e=>e.startIndex>s.contacts.endIndex&&e.startIndex<s.panellists.startIndex&&/lorna@|ana\.isabel@/i.test(nonempty(e)));
  if(contact)add('contact',one(contact),[paragraphModel('Ana Isabel (Impatient Health) +351 938938959 / ana.isabel@impatient.health',contact)]);
  add('panellists',region(s,s.panellists.endIndex,s.landing.startIndex),[...c.speakers.map(x=>speakerLine(x,proto.speaker,true)),speakerLine(c.d.host,proto.speaker,true,true)]);
  const originals=region(ref,ref.copy.endIndex,ref.agenda.startIndex).elements;add('copy',region(s,s.copy.endIndex,s.agenda.startIndex),splitLines(c.d.copy).map(t=>paragraphModel(t.replace(/^[-•]\s+/,''),originals.find(e=>nonempty(e)===t)||proto.body,/^[-•]\s+/.test(t)?{bullet:true}:{})));
 }else add('opening',region(s,s.tagline.endIndex,s.bios.startIndex),splitLines(c.intro).map(t=>paragraphModel(t,proto.body)));
 const bioParagraphs=c.speakers.flatMap((x,i)=>[...(i?[paragraphModel('',proto.normal)]:[]),speakerLine(x,proto.speaker),...splitLines(x.bio||x.name+' is '+x.title+' at '+x.company+'.').map(t=>paragraphModel(t,proto.normal))]);
 add('bios',region(s,s.bios.endIndex,kind==='agenda'?s.end.startIndex:s.checklist.startIndex),bioParagraphs);
 const questions=c.d.questions||[];
 add('registration',region(s,s.registration.endIndex,s.polls.startIndex),questions.length?questions.flatMap((q,i)=>[...(i?[paragraphModel('',proto.normal)]:[]),paragraphModel((i+1)+'. '+q.title,proto.question),...q.options.map(t=>paragraphModel(t,proto.bullet,{bullet:true}))]):[paragraphModel('No registration questions.',proto.normal)]);
 const pollParagraphs=[];let group='';
 c.polls.forEach((q,i)=>{const label=q.displayNumber||String(i+1),heading=q.groupTitle||q.title;
  if(heading!==group){if(i)pollParagraphs.push(paragraphModel('',proto.normal));pollParagraphs.push(paragraphModel('Poll '+(q.groupNumber||i+1)+': '+heading,proto.pollHeading),paragraphModel('',proto.normal));group=heading;}
  pollParagraphs.push(paragraphModel(label+') '+q.question+(q.type==='multiple'?' (Choose all that apply)':''),proto.pollQuestion));
  if(!q.rating)pollParagraphs.push(...q.answers.map(t=>paragraphModel(t,proto.pollAnswer,{bullet:true})));
  pollParagraphs.push(paragraphModel('',proto.normal));
 });
 while(pollParagraphs.length&&!pollParagraphs.at(-1).text)pollParagraphs.pop();
 add('polls',region(s,s.polls.endIndex,kind==='agenda'?s.bios.startIndex:undefined),pollParagraphs.length?pollParagraphs:[paragraphModel('Live polls to be agreed.',proto.normal)]);
 if(kind==='facilitator'){const last=s.ps.filter(nonempty).at(-1),end=s.content.at(-1).endIndex-1;if(end>last.endIndex)add('trailing-space',{start:last.endIndex,end,elements:s.ps.filter(e=>e.startIndex>=last.endIndex)},[]);}
 const rows=s.table.table.tableRows,table=agendaTable(w,p);
 if(rows.length!==c.pack.agenda.length+3)throw new HttpError(409,'The agenda table needs to be resized before writing.');
 let minute=0,part=0;
 c.pack.agenda.forEach((a,i)=>{
  const ri=i+3,row=rows[ri];
  const clock=table[ri][0];minute+=a.minutes;
  const content=i===0?[paragraphModel('Welcome, logistics, first live poll',rows[3].tableCells[1].content[0])]:i===c.pack.agenda.length-1?[paragraphModel('Outro & thanks',rows.at(-1).tableCells[1].content[0])]:[paragraphModel((/^(Part \d|Audience|Q&A)/i.test(a.section)?'':'Part '+(++part)+'. ')+a.section,proto.section),...splitLines(a.purpose).filter(Boolean).map(t=>paragraphModel(t.replace(/^[-•]\s*/,''),proto.prompt,{bullet:true})),...pollCues(c.polls,c.pack.agenda,i).map(t=>paragraphModel(t,proto.cue))];
  [ [paragraphModel(clock,row.tableCells[0].content[0])],content,[paragraphModel(table[ri][2],row.tableCells[2].content[0])] ].forEach((pars,ci)=>{
   const items=row.tableCells[ci].content.filter(e=>e.paragraph);add('row-'+ri+'-'+ci,{start:items[0].startIndex,end:items.at(-1).endIndex-1,elements:items},pars);
  });
 });
 return {edits,structure:s,source:ref,content:c};
}
function formatting(tab,model){
 const ps=model.prototype?.paragraph||{},named=tab.namedStyles?.styles||[],normal=named.find(x=>x.namedStyleType==='NORMAL_TEXT')||{},heading=named.find(x=>x.namedStyleType===ps.paragraphStyle?.namedStyleType)||{};
 const paragraphStyle={...pick(normal.paragraphStyle,pfields),...pick(heading.paragraphStyle,pfields),...pick(ps.paragraphStyle,pfields)};
 if(!model.bullet&&model.bullet!==undefined){paragraphStyle.indentStart=zero;paragraphStyle.indentFirstLine=zero;}
 const textStyle={...pick(normal.textStyle,tfields),...pick(heading.textStyle,tfields),...pick(ps.elements?.find(x=>x.textRun)?.textRun?.textStyle,tfields),link:undefined};
 delete textStyle.link;if(model.bold){textStyle.bold=false;textStyle.strikethrough=false;}
 return {paragraphStyle,textStyle};
}
export function editRequests(edit,tab,sourceTab){
 const text=edit.paragraphs.map(x=>x.text).join('\n');
 const old=edit.elements.map(paragraphText).join('').replace(/\n$/,'');
 if(text===old)return [];
 const requests=[],range={startIndex:edit.start,endIndex:edit.end,tabId:tab.tabId};
 if(edit.end>edit.start)requests.push({deleteContentRange:{range}});
 if(!text)return requests;
 requests.push({insertText:{location:{index:edit.start,tabId:tab.tabId},text}});
 let index=edit.start;
 for(const model of edit.paragraphs){
  const end=index+model.text.length,range={startIndex:index,endIndex:end+1,tabId:tab.tabId},{paragraphStyle,textStyle}=formatting(sourceTab,model);
  const fields=edit.key.startsWith('row-')?pfields.filter(x=>x!=='pageBreakBefore'):pfields;
  if(edit.key.startsWith('row-'))delete paragraphStyle.pageBreakBefore;
  requests.push({deleteParagraphBullets:{range}},{updateParagraphStyle:{range,paragraphStyle,fields:fields.join(',')}});
  if(end>index)requests.push({updateTextStyle:{range:{...range,endIndex:end},textStyle,fields:tfields.join(',')}});
  if(model.bullet??!!model.prototype?.paragraph?.bullet)requests.push({createParagraphBullets:{range,bulletPreset:'BULLET_DISC_CIRCLE_SQUARE'}});
  for(const r of model.bold||[])if(r.end>r.start)requests.push({updateTextStyle:{range:{startIndex:index+r.start,endIndex:index+r.end,tabId:tab.tabId},textStyle:{bold:true},fields:'bold'}});
  index=end+1;
 }
 return requests;
}
export function documentRequests(doc,source,w,p,kind){
 const {edits,structure:s,source:ref,content:c}=templateEdits(doc,source,w,p,kind),requests=[];
 for(const e of edits.sort((a,b)=>b.start-a.start))requests.push(...editRequests(e,s.tab,ref.tab));
 // Replacing title/copy shifts the hyperlink, so link it in a separate re-read.
 return {requests,landing:c.landing};
}
export function tableResizeRequests(doc,kind,agendaLength){
 const s=templateStructure(doc,kind),desired=agendaLength+3,current=s.table.table.tableRows.length,requests=[];
 if(desired<6||desired>13)throw new HttpError(400,'Use an introduction, discussion sections and a short close.');
 if(desired>current)for(let n=current;n<desired;n++)requests.push({insertTableRow:{tableCellLocation:{tableStartLocation:{index:s.table.startIndex,tabId:s.tab.tabId},rowIndex:n-2,columnIndex:0},insertBelow:true}});
 else for(let n=current;n>desired;n--)requests.push({deleteTableRow:{tableCellLocation:{tableStartLocation:{index:s.table.startIndex,tabId:s.tab.tabId},rowIndex:n-2,columnIndex:0}}});
 return requests;
}
