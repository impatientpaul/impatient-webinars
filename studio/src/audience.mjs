import {HttpError,csv,text,now} from './util.mjs';
const key=s=>String(s||'').trim().toLowerCase().replace(/[^a-z0-9]/g,'');
const yes=s=>/^(yes|true|1|opted in|confirmed)$/i.test(String(s||'').trim());
const no=s=>/^(no|false|0|opted out)$/i.test(String(s||'').trim());
export function parseCSV(source){
 if(typeof source!=='string'||source.length>1500000)throw new HttpError(400,'Use a CSV file below 1.5 MB.');
 const rows=[];let row=[],cell='',quoted=false;
 for(let i=0;i<source.length;i++){const c=source[i];if(c==='"'){if(quoted&&source[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}else if(c===','&&!quoted){row.push(cell);cell='';}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&source[i+1]==='\n')i++;row.push(cell);if(row.some(x=>x.trim()))rows.push(row);row=[];cell='';}else cell+=c;}
 if(quoted)throw new HttpError(400,'The CSV contains an unclosed quoted field. Export it again.');
 row.push(cell);if(row.some(x=>x.trim()))rows.push(row);if(rows.length<2)throw new HttpError(400,'The CSV has no data rows.');
 const headers=rows.shift().map(x=>x.replace(/^\uFEFF/,'').trim());if(new Set(headers.map(key)).size!==headers.length)throw new HttpError(400,'The CSV has duplicate column headings. Give each column a different name.');
 return rows.map((cells,i)=>{if(cells.length!==headers.length)throw new HttpError(400,'CSV row '+(i+2)+' has a different number of columns.');return Object.fromEntries(headers.map((h,j)=>[h,cells[j]]));});
}
function pick(row,names){for(const name of names){const k=Object.keys(row).find(x=>key(x)===key(name));if(k!==undefined)return String(row[k]??'').trim();}return '';}
export function importAudience(input,definition){
 const registration=parseCSV(input.registrationCSV),attendance=input.attendanceCSV?parseCSV(input.attendanceCSV):null;
 const email=row=>pick(row,['Email','Email address','User email','Work email']);
 if(!registration.some(r=>email(r)))throw new HttpError(400,'The registration CSV needs an Email column.');
 if(attendance&&!attendance.some(r=>email(r)))throw new HttpError(400,'The attendance CSV needs an Email column.');
 return {kind:'csv',source:text(input.sourceName,200)||'Uploaded CSV files',extracted_at:now(),attendanceAvailable:!!attendance,registration:registration.map(r=>({email:email(r),first_name:pick(r,['First name']),last_name:pick(r,['Last name']),organization:pick(r,['Company','Organization']),job_title:pick(r,['Job title']),country:pick(r,['Country']),source:pick(r,['Source','Partner','Registration source']),consent:pick(r,[definition.consent,'Consent','Marketing consent']),answers:Object.fromEntries(definition.questions.map(q=>[q.title,pick(r,[q.title,q.field])]))})),attendance:(attendance||[]).map(r=>({email:email(r),status:pick(r,['Attendance','Status','Attended'])||'attended',duration:pick(r,['Duration (minutes)','Duration','Time in session (minutes)'])})),issues:[]};
}
export function sampleAudience(definition){
 const names=[['Alex','Patel'],['Sam','Jones'],['Robin','Taylor'],['Casey','Wilson'],['Morgan','Brown']];
 return {kind:'sample',source:'Fictional sample results for testing',extracted_at:now(),attendanceAvailable:true,registration:names.map(([first_name,last_name],i)=>({email:`sample${i+1}@example.com`,first_name,last_name,organization:'Example company',job_title:'Example role',country:i%2?'GB':'US',source:i%2?'Partner':'Impatient',consent:i===4?'':i===3?'No':'Yes',answers:Object.fromEntries(definition.questions.map(q=>[q.title,q.options[i%q.options.length]||'']))})),attendance:names.slice(0,3).map((_,i)=>({email:`sample${i+1}@example.com`,status:'attended',duration:45+i})),issues:['These are fictional results. They describe neither this webinar nor a past event.']};
}
export function fromZoom(raw,w){
 return {kind:'zoom',source:'Zoom event '+w.zoom_event_id,extracted_at:now(),attendanceAvailable:true,registration:raw.registration.map(r=>{const questions=(r.tickets||[]).flatMap(t=>t.questions||[]),answer=title=>questions.find(q=>q.title===title)?.answer||'';return {...r,organization:answer('Company')||answer('Organization'),job_title:answer('Job Title'),country:answer('Country/Region')||answer('Country'),source:r.registration_source||r.tickets?.[0]?.registration_source||'',consent:answer(w.data.consent),answers:Object.fromEntries(w.data.questions.map(q=>[q.title,answer(q.title)]))};}),attendance:raw.attendance.map(r=>{const sessions=(r.session_attendance||[]).filter(s=>s.session_id===w.zoom_session_id);return {email:r.email,status:sessions.some(s=>s.session_attendance==='attended')?'attended':sessions.some(s=>s.session_attendance==='absent')?'absent':'unknown',duration:sessions.length?Math.max(...sessions.map(s=>Number(s.duration_spent_in_session)||0)):''};}),issues:!raw.polls?['Live poll results were not available. No live poll findings are included.']:raw.pollError?['Poll results could not be retrieved. No poll findings are included.']:[],polls:raw.polls||null};
}
export function analyseAudience(source,definition){
 const grouped=new Map(),attendance=new Map(),issues=[...(source.issues||[])];let omitted=0,duplicates=0;
 for(const r of source.registration){const email=String(r.email||'').trim().toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){omitted++;continue;}if(grouped.has(email)){duplicates++;grouped.get(email).push(r);}else grouped.set(email,[r]);}
 for(const r of source.attendance||[]){const email=String(r.email||'').trim().toLowerCase();if(!attendance.has(email))attendance.set(email,[]);attendance.get(email).push(r);}
 const unique=arr=>[...new Set(arr.filter(Boolean))],rows=[];
 for(const [email,entries]of grouped){const r=entries[0],a=attendance.get(email)||[],statuses=a.map(x=>String(x.status).toLowerCase()),consents=unique(entries.map(x=>yes(x.consent)?'Yes':no(x.consent)?'No':'Unknown'));
  const status=statuses.some(x=>['attended','yes','true','1'].includes(x))?'attended':statuses.some(x=>['absent','no','false','0','no-show'].includes(x))?'absent':a.length?'unknown':source.kind!=='zoom'&&source.attendanceAvailable?'absent':'unknown';
  const duration=a.map(x=>x.duration).filter(x=>x!==''&&x!==undefined&&x!==null&&Number.isFinite(Number(x))&&Number(x)>=0).map(Number);
  rows.push({...r,email,attendance:status,duration:duration.length?Math.max(...duration):null,consent:consents.length===1?consents[0]:'Unknown',answers:Object.fromEntries(definition.questions.map(q=>{const v=unique(entries.map(x=>x.answers?.[q.title]));return [q.title,v.length===1&&q.options.includes(v[0])?v[0]:'Unknown'];}))});
 }
 if(omitted)issues.push(`${omitted} rows had no usable email and were excluded from person-level totals.`);
 if(duplicates)issues.push(`${duplicates} duplicate registration rows were combined by email.`);
 const counts={attended:0,absent:0,unknown:0},consent={yes:0,no:0,unknown:0},sources={};
 for(const r of rows){counts[r.attendance]++;consent[r.consent==='Yes'?'yes':r.consent==='No'?'no':'unknown']++;const k=r.source||'Unknown';sources[k]=(sources[k]||0)+1;}
 const stats={source:source.source,sample:source.kind==='sample',extracted_at:source.extracted_at,registration_records:source.registration.length,unique_registration_emails:rows.length,webinar_session_attendance:counts,attendance_rate:counts.unknown||!rows.length?null:{numerator:counts.attended,denominator:rows.length,percent:Math.round(counts.attended/rows.length*1000)/10},consent,sources,registration_questions:definition.questions.map(q=>({question:q.title,denominator:rows.length,answers:Object.fromEntries(q.options.map(o=>[o,rows.filter(r=>r.answers[q.title]===o).length])),missing:rows.filter(r=>r.answers[q.title]==='Unknown').length})),definitions:['People are matched by email, never by name.','Attendance refers to this webinar session, not the Zoom lobby.','For repeated rows, duration is the highest reported value per email; it is not summed.','Missing or conflicting consent is Unknown.'],issues};
 return {stats,rows};
}
export function audienceCSV(rows,definition,segment){
 const allowed=['all','attended','absent','consented'];if(!allowed.includes(segment))throw new HttpError(400,'Choose an audience segment.');
 const selected=rows.filter(r=>segment==='all'||(segment==='consented'?r.consent==='Yes':r.attendance===segment));
 return csv([['First name','Last name','Email','Company','Job title','Country','Attendance','Duration (minutes)','Consent','Source',...definition.questions.map(q=>q.title)],...selected.map(r=>[r.first_name,r.last_name,r.email,r.organization,r.job_title,r.country,r.attendance,r.duration,r.consent,r.source,...definition.questions.map(q=>r.answers[q.title])])]);
}
