import {parseHTML} from 'linkedom';
import {validateData,DEFAULT_CONSENT,TEMPLATES} from './domain.mjs';

export function copyText(element){
 if(!element)return '';
 return [...element.childNodes].map(n=>n.nodeType===3?n.textContent:n.tagName==='EM'?'*'+copyText(n)+'*':n.tagName==='BR'?'\n':copyText(n)).join('').trim();
}
const htmlText=html=>copyText(parseHTML('<div>'+html+'</div>').document.querySelector('div'));
export function originalDate(text){
 const iso=String(text).match(/\b(20\d\d-\d\d-\d\d)(?=T|\s|$)/);if(iso)return iso[1];
 const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
 const m=String(text).match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20\d\d)\b/i);
 return m?m[3]+'-'+String(months.findIndex(x=>x.toLowerCase()===m[2].toLowerCase())+1).padStart(2,'0')+'-'+m[1].padStart(2,'0'):null;
}

function entry(number,date,raw){
 if(!date||!raw.title||!raw.copy||!raw.speakers.length)throw new Error('Webinar '+number+' is missing its original date or content.');
 const data=validateData({...raw,date:'',timezone:'Europe/London',consent:DEFAULT_CONSENT,questions:[],trackingPartners:[],registrationMode:'zoom',registrationUrl:'',closingTitle:'Join the *conversation.*'});
 const notes=[];
 if(data.speakers.some(x=>!x.image||!x.title||!x.company))notes.push('Some original speaker photos or job details are missing. Add them before publishing.');
 const {min,max}=TEMPLATES.find(x=>x.id===data.template);
 if(data.speakers.length<min)notes.push('Add at least '+min+' speakers before publishing.');
 if(data.speakers.length>max)notes.push('This event has '+data.speakers.length+' speakers. The '+data.template+' layout supports up to '+max+'; choose which speakers to keep.');
 return {number,date,title:data.title.replace(/\*/g,'').replace(/\s+/g,' '),template:data.template,speakerCount:data.speakers.length,url:'https://www.impatient.health/webinars/webinar'+number+'/',notes,data};
}

export function legacyArchiveEntry(number,source,asset){
 const people=source.speakers.filter(x=>x.role!=='Host'&&x.name!=='Paul Simms');
 const host=source.speakers.find(x=>x.role==='Host'||x.name==='Paul Simms');
 return entry(number,originalDate(source.date),{template:'panel',title:htmlText(source.title),tagline:source.premise,bodyTitle:htmlText(source.heading),copy:source.summary.join('\n\n'),topics:source.topics,discussionTitle:'We’ll *explore.*',hero:asset('assets/heroes/webinar'+number+'.webp'),heroAlt:htmlText(source.title).replace(/\*/g,''),
  speakers:people.map(s=>({name:s.name,title:s.role,company:s.company,image:s.image?asset('assets/speakers/'+s.image):''})),
  host:{name:host?.name||'Paul Simms',title:'CEO',company:'Impatient Health',image:asset(host?.image?'assets/speakers/'+host.image:'studio/templates/panel/assets/paul.png'),label:'Hosted by'}});
}

export function htmlArchiveEntry(number,html,asset){
 const {document:d}=parseHTML(html),one=s=>d.querySelector(s),all=s=>[...d.querySelectorAll(s)];
 const template=one('.debaters')?'debate':one('.guest-grid')?'fireside':'panel';
 const photo=n=>n?asset(n.getAttribute('src')):'';
 const role=n=>{const company=n?.querySelector('strong')?.textContent||'';return {title:copyText(n).replace(company,'').trim(),company};};
 let speakers,host;
 if(template==='panel'){
  speakers=all('.person').map(n=>({name:copyText(n.querySelector('h2')),...role(n.querySelector('p')),image:photo(n.querySelector('img'))}));
  const hostIndex=speakers.findIndex(x=>x.name==='Paul Simms');host=hostIndex>=0?speakers.splice(hostIndex,1)[0]:null;
 }else{
  speakers=all(template==='fireside'?'.guest':'.debater').map(n=>({name:copyText(n.querySelector('h2')),...role(n.querySelector(template==='fireside'?'.guest-details p':'.role')),image:photo(n.querySelector('.portrait img')),position:n.querySelector('.stance')?.textContent.trim()||'',argument:copyText(n.querySelector('.debater-details > p:last-child'))}));
  host={name:copyText(one('.host h2')),title:'CEO',company:'Impatient Health',image:photo(one('.host img')),label:copyText(one('.host-label'))};
 }
 const prose=one(template==='debate'?'.premise .prose':'.argument .prose');
 const body=[...prose?.children||[]].filter(n=>!n.matches('.body-registration,.body-recording')).map(copyText).filter(Boolean).join('\n\n');
 return entry(number,originalDate(one('time[datetime]')?.getAttribute('datetime')||one('[data-start]')?.getAttribute('data-start')||copyText(one('.event-time'))),{
  template,title:copyText(one('#event-title')),tagline:copyText(one(template==='panel'?'.hero-copy .premise p,.hero-copy .premise':'.hero-premise')),copy:body,
  bodyTitle:copyText(one(template==='debate'?'#premise-title':'#argument-title')),hero:photo(one('.hero-photograph img')),heroAlt:one('.hero-photograph img')?.getAttribute('alt'),
  motion:copyText(one('#motion-title')),divider:photo(one('.glove-break img')),speakers,host:host||{name:'Paul Simms',title:'CEO',company:'Impatient Health',image:''},
  topics:all(template==='panel'?'.discussion-topics li':'.questions ol li p').map(copyText),discussionTitle:copyText(one(template==='panel'?'#discussion-title':'#questions-title'))
 });
}
