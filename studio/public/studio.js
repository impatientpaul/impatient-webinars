import {steps,stages,stageFor,stageSteps,readSession,signInSession,progressFor,jobLabel,dateLabel} from './studio-state.js';

import {preparationView,pollsView,reportView} from './production-ui.js';
import {googleSettings,googleImportHelp} from './google-ui.js';
import {zones,zoneLabel,cropLimit,copyTopics,previewGeometry} from './editor-helpers.js';

const $=s=>document.querySelector(s),app=$('#app');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const plain=s=>String(s||'').replace(/\*/g,'').replace(/\n/g,' ');
let session,w,step='brief',pollTimer,busy=false,filter='all',production={data:{},revision:0},productionSaved={},dirty=false,savedWebinars=[],hiddenView=false,previewObserver;
const reviewLinks=new Map();
const questionGuide='https://docs.google.com/document/d/1KCroFFzZdVD_eqm83vB7rE7M0HGue_rdJkgA5AEAYdM/edit';
const trash='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg>';
const pendingImageLinks=new Map();
const imageLinkKey=key=>w.id+':'+key;
const button=(label,action,style='secondary',args='')=>`<button type="button" class="${style}" data-action="${action}" ${args}>${label}</button>`;
const field=(label,key,value='',type='text',help='')=>`<label class="field">${label}<input type="${type}" data-field="${key}" value="${esc(value)}">${help?`<span class="help">${help}</span>`:''}</label>`;
const area=(label,key,value='',rows=5)=>`<label class="field">${label}<textarea data-field="${key}" rows="${rows}">${esc(value)}</textarea></label>`;
const input=(label,name,type='text')=>`<label class="field">${label}<input name="${name}" type="${type}" required></label>`;
const artifacts=kind=>(w.artifacts||[]).filter(a=>a.kind===kind);
function lastStep(id,fallback){try{const value=localStorage.getItem('studio-step:'+id);return steps.some(([key])=>key===value)?value:fallback;}catch{return fallback;}}
const templateName=id=>session.templates.find(t=>t.id===id)?.name||'Template not selected';
const arrow='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';

async function api(path,method='GET',data){
  const r=await fetch(path,{method,headers:{...(data instanceof Blob?{}:{'content-type':'application/json'}),...(session?.csrf?{'x-csrf-token':session.csrf}:{})},body:data instanceof Blob?data:data?JSON.stringify(data):undefined});
  const j=await r.json();if(!r.ok)throw Object.assign(new Error(j.error||'This step could not be completed. Please try again.'),{status:r.status});return j;
}
function notice(message,error=false){
  const modal=$('dialog.modal[open]');if(error&&modal){modal.querySelector('.modal-notice')?.remove();modal.querySelector('.modal-actions').insertAdjacentHTML('beforebegin',`<p class="notice-block modal-notice" role="alert">${esc(message)}</p>`);return;}
  const n=$('#notice');n.innerHTML=`<span>${esc(message)}</span><button type="button" data-action="dismiss-notice" aria-label="Dismiss message">×</button>`;
  n.hidden=false;n.classList.toggle('error',error);n.setAttribute('role',error?'alert':'status');clearTimeout(n.timer);
  if(!error)n.timer=setTimeout(()=>n.hidden=true,6000);
}
async function action(fn,control){
  if(busy)return;busy=true;app.setAttribute('aria-busy','true');if(control)control.disabled=true;
  try{return await fn();}catch(e){notice(e instanceof TypeError?'That step couldn’t be completed. Your saved work is safe; reload and try again.':e.message,true);}
  finally{busy=false;app.removeAttribute('aria-busy');if(control?.isConnected)control.disabled=false;}
}
async function refreshSession(){session=readSession(await api('/api/session'));header();}
function header(){
  $('#account').innerHTML=session?.user?`<a href="#" class="nav-link">Webinars</a><a href="#settings" class="nav-link">Settings</a><span class="account-name">${esc(session.user.name)}</span>${button('Sign out','logout','quiet')}`:'';
}
function loginView(setup=false){
  app.innerHTML=`<section class="login"><h1>${setup?'Set up Webinar Studio':'Sign in to Webinar Studio'}</h1><p class="intro">Create webinar pages, prepare the session and report on the results.</p><form id="login-form">${setup?input('Setup code','token','password')+input('Your name','name'):''}${input('Email address','email','email')}${input('Password','password','password')}<button class="cyan" type="submit">${setup?'Create administrator account':'Sign in'}</button></form></section>`;
  $('#login-form [name=email]').autocomplete='username';$('#login-form [name=password]').autocomplete=setup?'new-password':'current-password';
  $('#login-form').onsubmit=e=>{e.preventDefault();return action(async()=>{
    const data=Object.fromEntries(new FormData(e.target));
    if(setup){await api('/api/bootstrap','POST',data);loginView();notice('Account created. Sign in to continue.');}
    else{session=await signInSession(api,data);$('#notice').hidden=true;header();history.replaceState(null,'','#');await home();}
  },e.submitter);};
}
async function accountSetupView(token){
  history.replaceState(null,'',location.pathname+location.search);
  const info=await api('/api/account-setup','POST',{token});
  app.innerHTML=`<section class="login"><h1>Set your Studio password</h1><p class="intro">Your sign-in email is <strong>${esc(info.email)}</strong>.</p><form id="account-setup-form">${input('Your name','name')}<label class="field">Password<input name="password" type="password" autocomplete="new-password" minlength="14" maxlength="256" required><span class="help">Use at least 14 characters.</span></label><label class="field">Repeat password<input name="confirmation" type="password" autocomplete="new-password" minlength="14" maxlength="256" required></label><button class="cyan">Save password</button></form></section>`;
  $('#account-setup-form [name=name]').value=info.name;
  $('#account-setup-form').onsubmit=e=>{e.preventDefault();return action(async()=>{
    const data=Object.fromEntries(new FormData(e.target));if(data.password!==data.confirmation)throw new Error('The passwords don’t match.');
    await api('/api/account-setup/complete','POST',{token,name:data.name,password:data.password});token='';await refreshSession();await home();notice('Your account is ready. Start with a test webinar to try the process.');
  },e.submitter);};
}
async function home(){
  clearTimeout(pollTimer);previewObserver?.disconnect();w=null;const list=await api('/api/webinars'+(hiddenView?'?hidden=1':''));if(!hiddenView)savedWebinars=list;
  app.innerHTML=`<section class="dashboard-intro"><h1>Your webinars</h1><p class="intro">Create the page, prepare the session and report on the results.</p></section>
  <div class="start-options"><article class="start-card"><div><h2>Create a test webinar</h2><p>Try the full process without publishing a real event. It won’t use a webinar number.</p></div>${button('Create a test webinar '+arrow,'start','cyan','data-mode="practice"')}</article>
  <article class="start-card"><div><h2>Create a real webinar</h2><p>Create an upcoming event and publish its page on impatient.health.</p></div>${button('Create a real webinar '+arrow,'start','cyan','data-mode="live"')}</article></div>
  <section class="saved-section" aria-labelledby="saved-title"><div class="list-heading"><div><h2 id="saved-title">${hiddenView?'Hidden webinars':'Saved webinars'}</h2><p>${hiddenView?'Restore an item, or remove its session from Zoom.':'Continue where you left off.'}</p></div><div class="saved-tools">${button(hiddenView?'Back to saved webinars':'Hidden webinars','toggle-hidden','quiet')}<div class="filters" role="group" aria-label="Filter webinars">${[['all','All'],['live','Real webinars'],['practice','Test webinars']].map(([key,label])=>button(label,'filter',filter===key?'selected':'quiet',`data-filter="${key}" aria-pressed="${filter===key}"`)).join('')}</div></div></div>
  <div class="webinar-list">${list.filter(x=>filter==='all'||x.mode===filter).length?`<div class="list-columns" aria-hidden="true"><span>Webinar</span><span>Date</span><span>Status</span><span></span></div>`+list.filter(x=>filter==='all'||x.mode===filter).map(x=>{const p=progressFor(x);return `<article class="webinar-row"><div><div class="row-title"><span class="badge ${x.mode}">${x.mode==='practice'?'Test':'Real webinar'}</span>${x.number?`<span class="small">webinar${x.number}</span>`:''}</div><h3>${esc(plain(x.title)||'Untitled webinar')}</h3><p class="small muted">${esc(templateName(x.template))}</p></div><div class="webinar-date"><span class="mobile-label">Date</span>${esc(dateLabel(x.start,x.timezone))}</div><div><span class="mobile-label">Status</span><span class="status ${p.tone}">${esc(p.label)}</span></div><div class="row-actions">${hiddenView?button('Restore','restore-webinar','secondary',`data-id="${esc(x.id)}"`):button(x.status==='published'?'View':'Continue','open','secondary',`data-id="${esc(x.id)}" data-step="${lastStep(x.id,p.step)}" aria-label="${x.status==='published'?'View':'Continue'} ${esc(plain(x.title)||'untitled webinar')}"`)}${button(trash,'delete-webinar','icon-button',`data-id="${esc(x.id)}" aria-label="Remove ${esc(plain(x.title)||'untitled webinar')}" title="Remove webinar"`)}</div></article>`;}).join(''):`<div class="empty"><h3>${list.length?'No webinars in this view':'No saved webinars yet'}</h3><p>${list.length?'Choose another filter, or create a webinar above.':'Choose a test webinar or a real webinar above to get started.'}</p></div>`}</div></section>`;
}
function templateDiagram(id){return `<div class="template-diagram ${id}" aria-hidden="true"><div class="diagram-title"></div><div class="diagram-subtitle"></div><div class="diagram-body"><span></span><span></span><span></span></div></div>`;}
async function startDialog(mode){
  if(!session.templates.length)await refreshSession();
  if(!session.templates.length)throw new Error('The templates couldn’t be loaded. Please reload Studio.');
  let archive=[],archiveError='';
  try{archive=await api('/api/webinar-archive');}catch{archiveError='The past webinar list couldn’t be loaded. Close this window and try again, or start with empty fields.';}
  const originalDate=x=>dateLabel(x.date+'T12:00:00Z','Europe/London');
  const previousOptions=`<option value="">Choose a webinar</option>${archive.length?`<optgroup label="Past events">${archive.map(x=>`<option value="archive:${x.number}">${esc(x.title)} · ${esc(originalDate(x))}</option>`).join('')}</optgroup>`:''}${savedWebinars.length?`<optgroup label="Saved in this app">${savedWebinars.map(x=>`<option value="${esc(x.id)}">${esc(plain(x.title)||'Untitled webinar')} · ${esc(dateLabel(x.start,x.timezone))}${x.mode==='practice'?' · Test':''}</option>`).join('')}</optgroup>`:''}`;
  app.insertAdjacentHTML('beforeend',`<dialog class="modal" aria-labelledby="new-webinar-title">
    <div class="modal-heading"><h2 id="new-webinar-title">${mode==='practice'?'Create a test webinar':'Create a real webinar'}</h2>${button('×','close-modal','quiet','aria-label="Close"')}</div>
    <p>Choose a layout, then add your content.</p>
    <form id="new-webinar-form"><input type="hidden" name="mode" value="${mode}">
      <div class="template-options">${session.templates.map((t,i)=>`<label class="template-option">${templateDiagram(t.id)}<span class="choice-heading"><input type="radio" name="template" value="${t.id}" ${i===0?'checked':''}><strong>${esc(t.name)}</strong></span><span class="help">${esc(t.description)}</span><a href="/examples/${t.id}/" target="_blank" rel="noopener">View example</a></label>`).join('')}</div>
      <div class="copy-choice">
        <label class="check-row"><input type="checkbox" name="copyContent"><span>Start with content from a previous webinar</span></label>
        <div id="previous-choice" hidden>
          ${archiveError?`<p class="notice-block error" role="alert">${esc(archiveError)}</p>`:''}
          <label class="field">Choose the webinar to copy<select name="previous">${previousOptions}</select><span class="help">Reuse the layout, copy, speakers and photos. Choose a new date on the next screen.</span></label>
          <div id="previous-summary" class="notice-block" aria-live="polite" hidden></div>
        </div>
      </div>
      <div class="modal-actions">${button('Cancel','close-modal','quiet')}<button type="submit" class="cyan">Continue</button></div>
    </form>
  </dialog>`);
  $('dialog.modal').showModal();
  const previous=$('#new-webinar-form [name=previous]'),summary=$('#previous-summary');
  previous.onchange=()=>{
    const value=previous.value,source=value.startsWith('archive:')?archive.find(x=>x.number===Number(value.slice(8))):savedWebinars.find(x=>x.id===value);
    for(const choice of document.querySelectorAll('#new-webinar-form [name=template]')){
      choice.disabled=!!source;
      if(source)choice.checked=choice.value===source.template;
    }
    summary.hidden=!source;
    if(!source)return;
    summary.innerHTML=value.startsWith('archive:')?`<strong>${esc(templateName(source.template))} · ${source.speakerCount} speakers</strong><p>Originally held ${esc(originalDate(source))}. <a href="${esc(source.url)}" target="_blank" rel="noopener">View original page</a></p><p>Add registration questions for your new event. The original webinar stays unchanged.</p>${source.notes.map(n=>`<p>${esc(n)}</p>`).join('')}`:'<p>A new copy will be created. The saved webinar stays unchanged.</p>';
  };
  $('#new-webinar-form [name=copyContent]').onchange=e=>{
    $('#previous-choice').hidden=!e.target.checked;previous.required=e.target.checked;
    if(!e.target.checked){previous.value='';previous.onchange();}
  };
  $('#new-webinar-form').onsubmit=e=>{e.preventDefault();return action(async()=>{
    const data=Object.fromEntries(new FormData(e.target));
    if(data.copyContent&&!data.previous)throw new Error('Choose the webinar you want to copy.');
    const archived=data.previous?.startsWith('archive:');
    const created=data.previous&&!archived
      ?await api('/api/webinars/'+data.previous+'/clone','POST',{live:data.mode==='live',clearDate:true})
      :await api('/api/webinars','POST',{mode:data.mode,template:data.template,...(archived?{fromArchive:Number(data.previous.slice(8))}:{})});
    $('dialog.modal').close();$('dialog.modal').remove();location.hash='webinar/'+created.id+'/brief';
  },e.submitter);};
}
function imageEditor(label,key,value,posKey,pos=50,hero=false){
  const get=path=>path.split('.').reduce((o,k)=>o?.[k],w.data),stem=posKey.replace(/Position$/,''),x=get(stem+'X')??50,z=get(stem+'Zoom')??1;
  return `<div class="image-editor"><div class="image-crop-frame ${hero?'wide':''}">${value?`<img src="${esc(value.replace('erin-enhanced.png','erin-enhanced.jpg'))}" alt="${esc(label)} preview" style="object-position:${x}% ${pos}%;transform:scale(${z});transform-origin:${x}% ${pos}%" data-image-preview="${key}" data-hero="${hero}">`:`<div class="image-empty">Add ${label.toLowerCase()}</div>`}</div><div class="image-controls"><label class="field">${label}<input type="file" accept="image/png,image/jpeg,image/webp" data-image-upload="${key}"><span class="help">JPG, PNG or WebP. Up to 15 MB.</span></label><label class="field">Or paste a photo link<input type="url" data-image-link="${key}" value="${esc(pendingImageLinks.get(imageLinkKey(key))||'')}" placeholder="${hero?'Free Unsplash or Pexels page, or image link':'Link directly to the photo'}"></label>${button('Load image','image-import','secondary',`data-key="${key}"`)}<p class="help" data-quality="${key}">A preview appears here when the image is ready.</p><div class="crop-controls">${[['Left / right',stem+'X',x,0,100,1],['Up / down',posKey,pos,0,100,1],['Zoom',stem+'Zoom',z,1,3,0.05]].map(([name,k,v,min,max,inc])=>`<label class="field">${name}<input type="range" min="${min}" max="${max}" step="${inc}" data-field="${k}" value="${v}" data-crop="${key}" data-stem="${stem}"></label>`).join('')}</div></div></div>`;
}
function jobs(){return (w.jobs||[]).filter(j=>['queued','running'].includes(j.status)).map(j=>`<div class="job" role="status"><strong>${jobLabel(j.type)}…</strong><p>You can leave this page and return later.</p><progress max="100" value="${j.progress}"></progress></div>`).join('');}
function locked(){return '';}
function briefView(d){
  return `<h2>Webinar details</h2><p class="intro">Add the title, date and copy that will appear on the landing page.</p>${locked()}
  <details class="import-options"><summary>Fill the page from a Google Doc or pasted copy</summary><div class="rows">${field('Google Doc link','sourceDoc',d.sourceDoc,'url')}${button('Read document and fill draft','read-doc')}</div>${googleImportHelp(session)}${area('Or paste the copy here','sourceText','',6)}${button('Fill draft from pasted copy','import','secondary',session.features.copySuggestions?'':'disabled')}<p class="help">The title, tagline, body copy, speakers and discussion points will be identified for you to review.</p></details>
  <fieldset>${area('Webinar title','title',d.title,2)}<p class="help title-help">Put *asterisks* around words you want in italics.</p>${area('Tagline (the line below the title)','tagline',d.tagline,3)}
  <div class="form-section"><h3>Date and time</h3><div class="rows">${field('Date and start time','date',d.date,'datetime-local')}<label class="field">Time zone<select data-field="timezone">${zones.map(([z])=>`<option value="${z}" ${z===(d.timezone||'Europe/London')?'selected':''}>${zoneLabel(z,d.date)}</option>`).join('')}</select></label>${field('Duration in minutes','duration',d.duration,'number')}${field('Event format shown on the page','format',d.format)}</div></div>
  <div class="form-section"><h3>Registration platform</h3><label class="field">Where will people register?<select data-field="registrationMode"><option value="zoom" ${d.registrationMode!=='external'?'selected':''}>On this page — run the webinar in Zoom</option><option value="external" ${d.registrationMode==='external'?'selected':''}>On another platform, such as SpotMe</option></select></label><div id="external-registration-fields" ${d.registrationMode==='external'?'':'hidden'}>${field('Registration form link','registrationUrl',d.registrationUrl,'url','The Register buttons will open this page. That platform will handle registration, consent and joining emails.')}</div></div><div class="form-section"><h3>Page copy</h3>${area('Body copy','copy',d.copy,13)}</div></fieldset>
  ${artifacts('import').map(a=>`<div class="artifact"><h3>Imported copy for review</h3><p><strong>${esc(a.data.title)}</strong></p><div class="output">${esc(a.data.copy)}</div>${button('Use this copy','apply-import','cyan',`data-id="${a.id}"`)}${(a.data.issues||[]).map(x=>`<p>${esc(x)}</p>`).join('')}</div>`).join('')}`;
}
function designView(d){
  return `<h2>Speakers and images</h2><p class="intro">Add the people and images, then check the page preview.</p>${locked()}<fieldset><div class="current-template"><strong>${esc(templateName(d.template))} template</strong><a target="_blank" rel="noopener" href="/examples/${d.template}/">View example</a></div><details class="template-change"><summary>Change template</summary><div class="templates">${session.templates.map(t=>`<article class="template ${d.template===t.id?'chosen':''}">${templateDiagram(t.id)}<h3>${esc(t.name)}</h3><p>${esc(t.description)}</p><div class="actions">${button(d.template===t.id?'Selected':'Use this template','template',d.template===t.id?'cyan':'secondary',`data-template="${t.id}" ${d.template===t.id?'disabled':''}`)}<a target="_blank" rel="noopener" href="/examples/${t.id}/">View example</a></div></article>`).join('')}</div></details>
  ${d.template==='panel'?`<div class="form-section"><h3>Main image</h3>${imageEditor('Main image','hero',d.hero,'heroPosition',d.heroPosition,true)}</div>`:''}
  ${d.template==='debate'?`<div class="form-section"><h3>Debate motion</h3>${area('The motion','motion',d.motion,3)}${imageEditor('Optional divider image','divider',d.divider,'dividerPosition',d.dividerPosition,true)}</div>`:''}
  <div class="form-section"><h3>Speakers</h3>${d.speakers.map((s,i)=>`<section class="speaker"><h4>Speaker ${i+1}</h4><details class="profile-import"><summary>Fill details from a public profile</summary>${field('LinkedIn or company profile link',`speakers.${i}.profileUrl`,s.profileUrl,'url')}${button('Find speaker details','speaker-import','secondary',`data-index="${i}"`)}<p class="help">LinkedIn may require a sign-in that this app can’t use. If the link is blocked, open the profile yourself and paste the relevant text below.</p><label class="field">Or paste their profile text<textarea rows="4" data-profile-text="${i}" placeholder="Name, current role, company and short biography"></textarea></label>${button('Fill details from pasted text','speaker-text','secondary',`data-index="${i}"`)}</details><div class="speaker-fields"><div>${imageEditor('Speaker photo',`speakers.${i}.image`,s.image,`speakers.${i}.imagePosition`,s.imagePosition)}</div><div><div class="rows">${field('Name',`speakers.${i}.name`,s.name)}${field('Job title',`speakers.${i}.title`,s.title)}${field('Company',`speakers.${i}.company`,s.company)}${d.template==='debate'?field('Position',`speakers.${i}.position`,s.position||(i?'Against':'For')):''}</div>${d.template==='debate'?area('Their argument',`speakers.${i}.argument`,s.argument,4):''}</div></div></section>`).join('')}${d.template==='panel'?button('Add another speaker','add-speaker','secondary',d.speakers.length>=4?'disabled':''):''}</div>
  <div class="form-section"><h3>Logos</h3><label class="check-row"><input type="checkbox" data-field="coBrand" ${d.coBrand?'checked':''}><span>Show a partner logo beside Impatient</span></label><div id="partner-logo-fields" ${d.coBrand?'':'hidden'}>${field('Partner name','sponsor',d.sponsor)}<label class="field">Partner logo<input type="file" accept="image/png,image/jpeg,image/webp" data-image-upload="sponsorLogo"><span class="help">Use a tightly cropped logo, ideally a transparent PNG.</span></label>${d.sponsorLogo?`<div class="logo-preview"><span class="logo-impatient"><img src="/brand/logo-source.png" alt="Impatient"></span><img data-partner-preview src="${esc(d.sponsorLogo)}" alt="Partner"></div><label class="field">Partner logo size<input type="range" min="0.5" max="1.5" step="0.05" data-field="sponsorLogoScale" value="${d.sponsorLogoScale||1}"></label><p class="help">The logos start at a similar visual size. Adjust the partner logo if it looks too large or small.</p>`:''}</div></div>
  <div class="form-section"><h3>Host</h3><div class="rows">${field('Name','host.name',d.host.name)}${field('Job title','host.title',d.host.title)}${field('Company','host.company',d.host.company)}${field('Label above their name','host.label',d.host.label)}</div>${imageEditor('Host photo','host.image',d.host.image,'host.imagePosition',d.host.imagePosition)}</div>
  <div class="form-section"><h3>What the audience will explore</h3><p class="help">These points are taken from your page copy. Edit them here if needed.</p>${area('Topics shown on the page — one per line','topics',d.topics.join('\n'),5)}${button('Re-read the copy for topics','topics','secondary')}${artifacts('topics').slice(0,1).map(a=>`<div class="artifact"><ul>${a.data.topics.map(t=>'<li>'+esc(t)+'</li>').join('')}</ul>${button('Edit these discussion points','apply-topics','secondary',`data-id="${a.id}"`)}</div>`).join('')}<details><summary>Edit section headings</summary>${field('Body heading','bodyTitle',d.bodyTitle)}${field('Discussion heading','discussionTitle',d.discussionTitle)}${field('Closing heading','closingTitle',d.closingTitle)}</details></div></fieldset>
  <div class="form-section"><div class="preview-heading"><h3>Page preview</h3><div class="actions">${button('Refresh preview','preview','cyan')}<div class="preview-switch" role="group" aria-label="Preview screen size"><label><input type="radio" name="preview-size" value="desktop" checked><span>Laptop</span></label><label><input type="radio" name="preview-size" value="mobile"><span>Mobile</span></label></div><a href="/preview/${w.id}/" target="_blank" rel="noopener">Open full preview</a></div></div><div class="preview-stage"><iframe class="preview" title="Landing-page preview" src="/preview/${w.id}/"></iframe></div></div>`;
}
function registrationView(d){
 if(d.registrationMode==='external')return `<h2>Registration is handled on the other platform</h2><p>The Register buttons will open the form you supplied. Add your questions and consent wording there.</p><a target="_blank" rel="noopener" href="${esc(d.registrationUrl)}">Open the registration form</a>`;
  return `<h2>Registration form</h2><p class="intro">Add up to two questions to learn about your audience. They’re optional to include. Your questions and answer choices will be added automatically to the webinar’s registration form in Zoom.</p><fieldset>${session.features.copySuggestions?button('Draft question suggestions','questions'):''}<p class="help">Suggestions follow <a href="${questionGuide}" target="_blank" rel="noopener">Impatient’s question-writing guide</a>, using this webinar’s copy and speakers. Treat them as a first draft for review.</p>${d.questions.map((q,i)=>`<div class="question-section"><div class="list-heading"><h3>Question ${i+1}</h3>${button('Remove question','remove-question','quiet',`data-index="${i}"`)}</div>${area('Question',`questions.${i}.title`,q.title||'',2)}${area('Answer choices — one per line',`questions.${i}.options`,(q.options||[]).join('\n'),4)}</div>`).join('')}${d.questions.length<2?button('Add a question','add-question'):''}
  <div class="form-section"><h3>Marketing consent</h3><p>This text appears beside the checkbox on the registration form. The attendee’s answer is saved with their registration.</p>${area('Checkbox wording','consent',d.consent,4)}<label class="check-row"><input type="checkbox" data-field="consentRequired" ${d.consentRequired?'checked':''}><span>Require confirmation before registering</span></label><p class="help">If a sponsor will receive attendee details, include their name in the wording agreed for the event.</p></div></fieldset>
  ${artifacts('questions').map(a=>`<div class="artifact"><h3>Suggested questions</h3>${a.data.questions.map(q=>`<h4>${esc(q.title)}</h4><ul>${q.options.map(o=>'<li>'+esc(o)+'</li>').join('')}</ul>`).join('')}${button('Edit these suggestions','apply-questions','cyan',`data-id="${a.id}"`)}</div>`).join('')}${questionReviewView()}`;
}
function questionReviewView(){
 const link=reviewLinks.get(w.id),reviews=w.questionReviews||[];
 return `<section class="form-section"><h3>Review with Paul or the client</h3><p>Create a link they can open and edit without a login. Only the webinar title and questions are shared. Nothing is sent automatically.</p>${button('Create a review link','create-review','secondary',w.data.questions.length?'':'disabled')}${link?`<label class="field">Copy this link to your reviewer<input readonly value="${esc(link)}" onclick="this.select()"></label>${button('Copy review link','copy-review','secondary')}<p class="help">Anyone with the link can suggest changes once, for seven days. Review the feedback here before applying it. Create a new link for the next reviewer.</p>`:''}${reviews.map(r=>`<details><summary>${r.response?'Feedback from '+esc(r.response.reviewer):r.revoked_at?'Closed review':new Date(r.expires_at)<new Date()?'Expired review':'Waiting for feedback'} · ${new Date(r.created_at).toLocaleDateString('en-GB')}</summary>${r.response?`${r.response.questions.map(q=>`<h4>${esc(q.title)}</h4><ul>${q.options.map(o=>'<li>'+esc(o)+'</li>').join('')}</ul>`).join('')}<p>${esc(r.response.notes)}</p>${button('Edit from this feedback','apply-review','secondary',`data-id="${r.id}"`)}<p class="help">Check these suggestions against your current draft before saving; they may have been based on an earlier version.</p>`:''}${!r.revoked_at?button('Close this review link','revoke-review','quiet',`data-id="${r.id}"`):''}</details>`).join('')}${reviews.length?button('Check for feedback','refresh-review','quiet'):''}</section>`;
}
function externalPublishView(d){
 const test=w.mode==='practice',publication=artifacts(test?'publish-practice':'publish')[0];
 return `<h2>Check the registration link and publish</h2><p>People will register on the other platform. No Zoom event or registration form will be created here.</p><section class="form-section"><h3>1. Test the registration form</h3><div class="actions"><a class="button-link secondary" href="/test/${w.id}/" target="_blank" rel="noopener">Open your test page</a><a href="${esc(d.registrationUrl)}" target="_blank" rel="noopener">Open the external registration form</a></div><p>Check that Register opens the correct event, then complete a test registration there and check the joining email.</p><label class="check-row"><input id="external-checked" type="checkbox" ${d.externalChecked?'checked':''}><span>I’ve checked the destination and completed a successful test registration on the other platform.</span></label>${button('Save registration check','confirm-external','secondary')}${d.externalChecked?'<p class="status good">Your external registration check is saved.</p>':''}</section><section class="form-section"><h3>2. Publish the landing page</h3><p>${test?'This stays private to your team and won’t use a webinar number.':'This publishes the page at its own numbered address on impatient.health.'}</p>${button(publication?'Publish changes':test?'Publish test page':'Publish webinar page',test?'publish-practice':'publish','cyan',d.externalChecked?'':'disabled')}${publication?`<p><a href="${esc(publication.data.url)}" target="_blank" rel="noopener">View published page</a></p>`:''}</section>`;
}
function trackingView(d){return `<h2>Partner tracking links</h2><p class="intro">Give each partner a different link to the same landing page. Registrations will show which partner’s link brought them in.</p>${area('Partner names — one per line','trackingPartners',d.trackingPartners.join('\n'),5)}<p>After publishing, create a spreadsheet of links to share with partners. Keep each partner’s name consistent: it’s also used to identify them in the registration report.</p>${session.features.trackingSheets?`<label class="field">Client’s Google Drive folder<input id="tracking-folder" type="url" value="${esc(production.data.clientFolder||'')}" placeholder="Paste the client folder link"><span class="help">The link sheet will be saved in this webinar’s event folder.</span></label>`:''}${button('Create or update tracking spreadsheet','tracking','cyan',w.number?'':'disabled')}${!w.number?'<p class="help">Links become available when a real webinar page has been published.</p>':''}${!session.features.trackingSheets?'<p class="help">Google Sheets isn’t connected yet. You can download the same links as a spreadsheet file.</p>':''}${artifacts('tracking').slice(0,1).map(a=>`<div class="actions">${a.data.sheet?`<a href="${esc(a.data.sheet)}" target="_blank" rel="noopener">Open Google Sheet</a>`:''}<a href="/api/webinars/${w.id}/tracking.csv">Download links (CSV)</a></div>`).join('')}`;}

function publishView(d){
 if(d.registrationMode==='external')return externalPublishView(d);
 const ready=['practice-ready','registration-ready','published'].includes(w.status),zoomReady=ready||w.status==='zoom-ready',verified=!!d.registrationTest?.guest,emailed=!!d.emailConfirmed&&Date.now()-Date.parse(d.launchCheck?.at)<=86400000,test=w.mode==='practice',publication=artifacts(test?'publish-practice':'publish')[0],activeTest=d.testRegistration?.createdHere&&!d.testRegistration.removed&&d.testRegistration.email===session.user.email.toLowerCase();
 const row=(n,title,description,done,control)=>`<li class="check-step ${done?'done':''}"><span class="step-number" aria-hidden="true">${done?'✓':n}</span><div><h3>${title}</h3><p>${description}</p></div><div class="check-action">${control}</div></li>`;
 return `<h2>Test registration and publish</h2>${test?'<div class="notice-block">This is a test. Its page is visible only to signed-in team members and won’t use a webinar number. Test registrations still generate real confirmation emails.</div>':''}<ol class="checks">
 ${row(1,'Create the Zoom session and registration form','Use the button to create the session with your date, speakers and registration questions. Zoom may send a setup email to the account owner.',ready,ready?'<span class="status good">Ready for registrations</span>':button(zoomReady?'Enable registrations':'Create in Zoom','prepare-zoom','cyan'))}
 ${row(2,'Create a test registration',`Register yourself, using <strong>${esc(session.user.email)}</strong>, with sample answers filled in automatically. Studio checks the personal guest link, registration answers, consent and partner source in Zoom. You’ll receive a confirmation email.`,verified,ready?(activeTest?'<span class="help">Remove the earlier test below before sending another.</span>':button(verified?'Send another test':'Send test registration','automatic-test',verified?'secondary':'cyan')):'<span class="help">Available after step 1</span>')}
 </ol>${ready?`<div class="test-alternatives"><a target="_blank" rel="noopener" href="/test/${w.id}/">Or fill in the registration form yourself</a>${button('Check my registration','verify','quiet')}</div>`:''}
 ${verified?`<div class="notice-block good" role="status"><strong>Registration check passed.</strong><p>Your guest ticket and personal link, ${d.questions.length?d.questions.length+' question answer'+(d.questions.length===1?'':'s')+', ':''}consent and tracking source were found in Zoom.</p>${d.testRegistration?.removed?'<p>Your test registration has been removed. The successful check is saved.</p>':''}</div>`:''}${activeTest?`<div class="test-cleanup">${button('Remove my test registration','remove-test','secondary')}<p class="help">This removes only your automatic test registration. Zoom may email a cancellation notice. You can then test again, including any changed questions.</p></div>`:''}
 ${w.guestWarnings?`<p class="notice-block error" role="alert">Zoom guest access needs review. ${Number(w.guestWarnings)} ticket checks on this webinar could not verify guest access. <a href="/api/webinars/${w.id}/guest-checks.csv">Download the guest checks report</a> to review the affected tickets. A failed check does not prove a guest was blocked.</p>`:''}
 ${verified?`<section class="form-section"><h3>Check the actual lobby and emailed link</h3>
 ${emailed?'<p class="status good">Guest link, native access and lobby checked. This check lasts 24 hours.</p>':''}
 <p>Open the <a href="https://events.zoom.us/e/zess/build/${encodeURIComponent(w.zoom_event_id)}/lobby/configuration" target="_blank" rel="noopener">Zoom lobby editor for this event</a>. Save, reload and copy the actual text from Zoom. Studio compares it against the current landing page body, ignoring spacing and emphasis.</p>
 <label class="field">Address of the open Zoom lobby editor<input type="url" id="lobby-page" autocomplete="off"></label>
 <label class="field">Saved “About this session” text from Zoom<textarea rows="5" id="lobby-text"></textarea></label>
 <label class="check-row"><input type="checkbox" id="native-guest"><span>I checked Links &amp; Event Access. The native registration route allows fast join without a Zoom sign-in or security code.</span></label>
 <label class="check-row"><input type="checkbox" id="guest-tested"><span>I opened the confirmation sent to ${esc(d.registrationTest.email)} in a signed-out browser. The personal link led to the correct event without a sign-in or code.</span></label>
 ${button(emailed?'Recheck lobby and guest access':'Compare lobby and confirm guest access','email-confirmed','secondary',d.registrationTest.email===session.user.email.toLowerCase()?'':'disabled')}
 </section>`:''}
 <section class="publish-section"><h2>${publication?'Update the published page':test?'Publish the test page':'Publish the webinar page'}</h2><p>${test?'The published test page remains private to your team.':'The page will appear at its own numbered address on impatient.health.'}</p>${!verified||!emailed?'<p class="help">Verify your guest ticket, signed-out joining link and the Zoom lobby first.</p>':''}<div class="actions">${button(publication?'Publish changes':test?'Publish test page':'Publish webinar page',test?'publish-practice':'publish','cyan',verified&&emailed?'':'disabled')}${publication?`<a class="button-link secondary" target="_blank" rel="noopener" href="${esc(publication.data.url)}">View published page</a>`:''}</div>${publication?'<p class="help">Changing photos or page copy keeps the same webinar and registrations. Publish changes here when you’re ready.</p>':''}</section>`;
}

function editor(){
  try{localStorage.setItem('studio-step:'+w.id,step);}catch{}
  clearTimeout(pollTimer);previewObserver?.disconnect();const d=w.data,currentSteps=stageSteps(stageFor(step)),index=currentSteps.findIndex(([key])=>key===step),p=progressFor(w);
  app.innerHTML=`<div class="editor-heading"><a class="back-link" href="#">← All webinars</a><div class="editor-title"><div><div class="row-title"><span class="badge ${w.mode}">${w.mode==='practice'?'Test webinar':'Real webinar'}</span>${p.label!=='Draft'?`<span class="status ${p.tone}">${p.label}</span>`:''}</div><h1>${stageFor(step)==='landing'?'Create your landing page':stageFor(step)==='agenda'?'Draft the agenda document':stageFor(step)==='prepare'?'Final preparation':'Report and follow up'}</h1></div><div class="actions"><span id="save-state" class="help">${dirty?'Unsaved changes':'Saved'}</span>${button('Save','save','secondary','')}</div></div></div>
  <nav class="stage-tabs" aria-label="Webinar stages">${stages.map(([key,label])=>button(label,'stage',stageFor(step)===key?'active':'quiet',`data-stage="${key}" ${stageFor(step)===key?'aria-current="page"':''}`)).join('')}</nav><div class="workspace"><nav class="steps" aria-label="Webinar setup steps">${currentSteps.map(([key,label],i)=>button(`<span class="nav-number">${i+1}</span>${label}`,'step',key===step?'active':'',`data-step="${key}" ${key===step?'aria-current="step"':''}`)).join('')}<p>Your changes are saved when you move between steps.</p></nav><section class="editor">${jobs()}<div id="step-body">${stageFor(step)==='landing'?({brief:briefView,design:designView,registration:registrationView,publish:publishView,tracking:trackingView}[step]||briefView)(d):step==='polls'?pollsView(production.data,w):step==='report'?reportView(production.data,w):preparationView(step,production.data,w,session.features)}</div><div class="step-footer">${index>0?button('Back: '+currentSteps[index-1][1],'step','quiet',`data-step="${currentSteps[index-1][0]}"`):'<span></span>'}${index<currentSteps.length-1?button('Continue: '+currentSteps[index+1][1],'step','cyan',`data-step="${currentSteps[index+1][0]}"`):''}</div></section></div>`;
  const latest=w.jobs?.[0];if(latest?.status==='failed')$('#step-body').insertAdjacentHTML('afterbegin',`<div class="notice-block error" role="alert"><strong>${jobLabel(latest.type)} failed.</strong><p>${esc(latest.error)}</p></div>`);
  bindFields();bindProduction();watchJobs();
}
function assign(key,value){const parts=key.split('.');let obj=w.data;for(let i=0;i<parts.length-1;i++){const p=parts[i];if(obj[p]==null)obj[p]=/^\d+$/.test(parts[i+1])?[]:{};obj=obj[p];}obj[parts.at(-1)]=value;}
function collect(){document.querySelectorAll('[data-field]').forEach(el=>{const key=el.dataset.field;if(key==='sourceText')return;let value=el.type==='checkbox'?el.checked:el.value;if(['topics','trackingPartners'].includes(key)||key.endsWith('.options'))value=value.split('\n').map(x=>x.trim()).filter(Boolean);if(el.type==='range'||key==='duration')value=Number(value);assign(key,value);});}
function setProduction(value){production=value;productionSaved=structuredClone(value.data);}
const productionValue=(data,key)=>key==='polls'?(data[key]||[]):(data[key]||'');
const productionKeys=['prepNotes','finalNotes','pollNotes','reportNotes','clientName','clientFolder','recordingUrl','polls'];
async function save(){
 if(!w)return;
 if(stageFor(step)!=='landing'){
  collectProduction();const changes=Object.fromEntries(productionKeys.filter(k=>JSON.stringify(productionValue(production.data,k))!==JSON.stringify(productionValue(productionSaved,k))).map(k=>[k,production.data[k]]));
  if(Object.keys(changes).length){
   const path='/api/webinars/'+w.id+'/production';
   try{setProduction(await api(path,'PATCH',{revision:production.revision,data:changes}));}
   catch(e){
    if(e.status!==409)throw e;
    const fresh=await api(path);
    if(Object.keys(changes).some(k=>JSON.stringify(productionValue(fresh.data,k))!==JSON.stringify(productionValue(productionSaved,k))))throw e;
    setProduction(await api(path,'PATCH',{revision:fresh.revision,data:changes}));
   }
  }
 }else{collect();const updated=await api('/api/webinars/'+w.id,'PATCH',{data:w.data,revision:w.revision});w={...w,...updated};}
 dirty=false;if($('#save-state'))$('#save-state').textContent='Saved';
}

async function checkImage(url){const img=new Image();img.src=url;try{await img.decode();}catch{throw new Error('This image could not be opened. Try a different file or image link.');}if(!img.naturalWidth||!img.naturalHeight)throw new Error('This image is empty.');}
async function upload(file){const init=await api('/api/webinars/'+w.id+'/upload','POST',{name:file.name,mime:file.type,size:file.size,kind:'image'});const parts=[];for(let offset=0,n=1;offset<file.size;offset+=init.partSize,n++){notice('Uploading '+file.name+' · '+Math.floor(offset/file.size*100)+'%');parts.push(await api('/api/uploads/'+init.id+'/'+n,'PUT',file.slice(offset,offset+init.partSize)));}return api('/api/uploads/'+init.id+'/complete','POST',{parts});}
function bindFields(){
 const frame=$('iframe.preview'),previewStage=$('.preview-stage');
 if(frame&&previewStage){
  const resize=()=>{const mobile=$('[name="preview-size"]:checked')?.value==='mobile',g=previewGeometry(previewStage.clientWidth,mobile);frame.style.width=g.width+'px';frame.style.height=g.height+'px';frame.style.transform=`scale(${g.scale})`;frame.style.left=g.left+'px';previewStage.style.height=g.visibleHeight+'px';};
  document.querySelectorAll('[name="preview-size"]').forEach(el=>el.onchange=resize);
  previewObserver=new ResizeObserver(resize);previewObserver.observe(previewStage);resize();
 }
 const dateField=$('[data-field="date"]');if(dateField)dateField.addEventListener('input',()=>{document.querySelectorAll('[data-field="timezone"] option').forEach(o=>o.textContent=zoneLabel(o.value,dateField.value));});
 const mode=$('[data-field="registrationMode"]');if(mode)mode.addEventListener('change',()=>{$('#external-registration-fields').hidden=mode.value!=='external';});
 const brand=$('[data-field="coBrand"]');if(brand)brand.addEventListener('change',()=>{$('#partner-logo-fields').hidden=!brand.checked;});
 const partner=$('[data-partner-preview]'),scale=$('[data-field="sponsorLogoScale"]');if(partner){const resize=()=>{const ratio=partner.naturalWidth/partner.naturalHeight||3,z=Number(scale.value)||1;assign('sponsorLogoRatio',ratio);partner.style.width=Math.min(230,Math.sqrt(4800*ratio)*z)+'px';partner.style.height=Math.min(76,Math.sqrt(4800/ratio)*z)+'px';};partner.onload=resize;if(partner.complete)resize();scale.addEventListener('input',resize);}
 document.querySelectorAll('[data-image-preview]').forEach(img=>{const update=()=>{if(!img.naturalWidth)return;const key=img.dataset.imagePreview,range=document.querySelector(`[data-crop="${key}"][data-field$="Zoom"]`),limit=cropLimit(img.naturalWidth,img.naturalHeight,img.dataset.hero==='true'),help=document.querySelector(`[data-quality="${key}"]`);if(range){range.max=limit.max;if(Number(range.value)>limit.max){range.value=limit.max;assign(range.dataset.field,limit.max);img.style.transform=`scale(${limit.max})`;markDirty();}}if(help)help.textContent=limit.small?'This image is small for the page. Use a larger original for a sharper result. Zoom is limited to protect image quality.':`Image loaded (${img.naturalWidth} × ${img.naturalHeight}). Zoom is limited to keep it sharp.`;};img.onload=update;img.onerror=()=>{const help=document.querySelector(`[data-quality="${img.dataset.imagePreview}"]`);if(help)help.textContent='This image could not be loaded. Replace it below.';};if(img.complete)update();});

  document.querySelectorAll('[data-image-link]').forEach(el=>el.addEventListener('input',()=>pendingImageLinks.set(imageLinkKey(el.dataset.imageLink),el.value)));
  document.querySelectorAll('[data-field]').forEach(el=>el.addEventListener('input',markDirty));
  document.querySelectorAll('[data-image-upload]').forEach(el=>el.onchange=()=>action(async()=>{if(!el.files[0])return;const local=URL.createObjectURL(el.files[0]);try{await checkImage(local);}finally{URL.revokeObjectURL(local);}collect();const r=await upload(el.files[0]);assign(el.dataset.imageUpload,r.url);pendingImageLinks.delete(imageLinkKey(el.dataset.imageUpload));const target=document.querySelector(`[data-field="${el.dataset.imageUpload}"]`);if(target)target.value=r.url;await save();w=await api('/api/webinars/'+w.id);editor();notice('Photo uploaded.');},el));
  document.querySelectorAll('[data-crop]').forEach(el=>el.oninput=()=>{collect();const preview=document.querySelector(`[data-image-preview="${el.dataset.crop}"]`),stem=el.dataset.stem,get=k=>k.split('.').reduce((o,p)=>o?.[p],w.data),x=get(stem+'X')??50,y=get(stem+'Position')??50,z=get(stem+'Zoom')??1;if(preview){preview.style.objectPosition=`${x}% ${y}%`;preview.style.transform=`scale(${z})`;preview.style.transformOrigin=`${x}% ${y}%`;}});
}
async function run(name,data={}){await save();
 try{await api('/api/webinars/'+w.id+'/'+name,'POST',data);}
 catch(error){
  if(['automatic-test','verify','email-confirmed'].includes(name)){w=await api('/api/webinars/'+w.id);editor();}
  throw error;
 }
 w=await api('/api/webinars/'+w.id);editor();}

function markDirty(){dirty=true;if($('#save-state'))$('#save-state').textContent='Unsaved changes';}
function collectProduction(){
  document.querySelectorAll('[data-production]').forEach(el=>{
    const parts=el.dataset.production.split('.');let obj=production.data;
    for(let i=0;i<parts.length-1;i++){if(obj[parts[i]]==null)obj[parts[i]]=/^\d+$/.test(parts[i+1])?[]:{};obj=obj[parts[i]];}
    let value=el.type==='checkbox'?el.checked:el.value;
    if(parts.at(-1)==='answers')value=value.split('\n').map(x=>x.trim()).filter(Boolean);
    obj[parts.at(-1)]=value;
  });
}
async function reloadProduction(){w=await api('/api/webinars/'+w.id);setProduction(await api('/api/webinars/'+w.id+'/production'));dirty=false;editor();}
function watchJobs(){
  if(!w.jobs?.some(j=>['running','queued'].includes(j.status)))return;
  const id=w.id;pollTimer=setTimeout(()=>{
    if(busy||dirty||document.activeElement?.matches('input,textarea,select')){watchJobs();return;}
    action(async()=>{if(w?.id===id)await reloadProduction();});
  },5000);
}
function bindProduction(){
  document.querySelectorAll('[data-production]').forEach(el=>el.addEventListener('input',markDirty));
  document.querySelectorAll('[data-notes-file]').forEach(el=>el.onchange=()=>action(async()=>{
    const file=el.files[0];if(!file)return;if(file.size>200000)throw new Error('Use a text file below 200 KB.');
    const value=await file.text();if(value.length>60000)throw new Error('Keep the key decisions and notes in a file below 60,000 characters.');
    const target=document.querySelector('[data-production="'+el.dataset.notesFile+'"]');const combined=[target.value,value].filter(Boolean).join('\n\n');if(combined.length>60000)throw new Error('The combined notes are too long. Keep the key decisions and discussion points.');target.value=combined;markDirty();await save();notice('Notes added and saved.');
  },el));
  if($('#results-upload'))$('#results-upload').onsubmit=e=>{e.preventDefault();return action(async()=>{
    await save();const read=async name=>{const f=e.target.querySelector('[name='+name+']').files[0];if(!f)return '';if(f.size>1500000)throw new Error('Each CSV must be below 1.5 MB.');return f.text();};
    const registrationCSV=await read('registration'),attendanceCSV=await read('attendance');
    await api('/api/webinars/'+w.id+'/production/import','POST',{registrationCSV,attendanceCSV,sourceName:'Uploaded Zoom exports'});await reloadProduction();notice('Results loaded. Add your discussion notes, then create the report.');
  },e.submitter);};
}
async function productionAction(a,b){
  if(!['produce','sample-results','sync-polls','add-poll','remove-poll','google-export','copy-draft'].includes(a))return false;
  const base='/api/webinars/'+w.id+'/production';
  if(a==='add-poll'||a==='remove-poll'){
    collectProduction();production.data.polls||=[];
    if(a==='add-poll'){if(production.data.polls.length>=10)return true;production.data.polls.push({title:'Poll '+(production.data.polls.length+1),question:'',answers:[],anonymous:true,type:'single',cue:''});}
    else production.data.polls.splice(Number(b.dataset.index),1);
    markDirty();await save();editor();return true;
  }
  if(a==='copy-draft'){
    const r=production.data.report,k=b.dataset.kind;await navigator.clipboard.writeText(r[k+'Subject']+'\n\n'+r[k+'Body']);notice('Email draft copied.');return true;
  }
  if(a==='sync-polls'){
    if(!$('#polls-reviewed')?.checked)throw new Error('Review the polls and tick the confirmation first.');
    await save();notice('Saving and checking the polls in Zoom…');await api(base+'/polls-sync','POST',{reviewed:true});await reloadProduction();notice('Polls saved and verified in Zoom.');return true;
  }
  await save();
  if(a==='produce'){await api(base+'/run','POST',{type:b.dataset.type,source:b.dataset.source||'saved'});await reloadProduction();return true;}
  if(a==='sample-results'){await api(base+'/run','POST',{type:'audience-load',source:'sample'});await reloadProduction();return true;}
  if(a==='google-export'){notice('Creating your Google files…');await api(base+'/google-export','POST',{scope:b.dataset.scope||'final'});await reloadProduction();notice('Google files are ready.');return true;}
  return false;
}

async function settingsView(){
  const admin=session.user.role==='admin',s=admin?await api('/api/settings'):null;
  const configured=key=>!!s?.configured?.[key];
  const setting=(label,key,type='password')=>`<label class="field">${label}<input ${s.managed?.includes(key)?'disabled':''} data-setting="${key}" type="${type}" autocomplete="off" placeholder="${s.managed?.includes(key)?'Managed for the team':configured(key)?'Saved — leave blank to keep':'Not connected'}" value="${type!=='password'?esc(s[key]||''):''}"></label>`;
  const service=(name,description,connected)=>`<div class="service-row"><div><h3>${name}</h3><p>${description}</p></div><span class="status ${connected?'good':'neutral'}">${connected?'Set up':'Not connected'}</span></div>`;
  app.innerHTML=`<div class="settings-heading"><a class="back-link" href="#">← All webinars</a><h1>Settings</h1></div><div class="settings-content"><section class="settings-card"><h2>Your account</h2><form id="profile-form"><div class="rows"><label class="field">Your name<input name="name" maxlength="100" value="${esc(session.user.name)}" required></label><label class="field">Sign-in email<input type="email" value="${esc(session.user.email)}" readonly></label></div><button type="submit" class="cyan">Save name</button></form></section>
  ${googleSettings(session,location.origin)}
  ${admin?`<section class="settings-card"><h2>Service connections</h2><p>Check that Zoom and page publishing are ready before creating an event.</p>${service('Zoom','Creates events and saves registrations, answers and consent.',session.features.zoom)}${service('Page publishing','Publishes webinar pages on impatient.health.',session.features.publishing)}${service('Google Docs, Slides and Sheets','Imports copy and exports session materials and tracking sheets.',session.features.documentImport)}${service('Drafting service','Creates agenda drafts, session packs, questions and reports.',session.features.copySuggestions)}<div class="actions">${button('Check services','connections','secondary')}</div><div id="connection-results" aria-live="polite"></div>
  <details class="advanced-settings"><summary>Manage service connections</summary><p class="help">These settings are for the person who manages Studio. Saved values can be left blank.</p><h3>Zoom</h3><div class="rows">${setting('Account ID','zoomAccount')}${setting('Client ID','zoomClient')}${setting('Client secret','zoomSecret')}<label class="field">Zoom hub<select data-setting="zoomHub" id="zoom-hubs"><option value="${esc(s.zoomHub)}">${s.zoomHub?'Current webinar hub':'Check services to find your hub'}</option></select></label></div><h3>Publishing</h3>${setting('Repository access token','githubToken')}<h3>Drafting service</h3>${setting('OpenAI API key','openaiKey')}${setting('Model','openaiModel','text')}<div class="actions">${button('Save connection settings','settings-save','cyan')}</div></details></section>
  <section class="settings-card"><h2>Invite a colleague</h2><p>Create a private link so they can choose their own password. They won’t need Zoom, GitHub, Cloudflare or Google logins.</p><form id="user-form"><div class="rows">${input('Name','name')}${input('Work email address','email','email')}</div><button type="submit" class="cyan">Create invitation link</button></form><div id="team-invite-result" aria-live="polite"></div></section>`:''}</div>`;
  $('#profile-form').onsubmit=e=>{e.preventDefault();return action(async()=>{const data=await api('/api/profile','POST',Object.fromEntries(new FormData(e.target)));session.user=data.user;header();notice('Your name has been updated.');},e.submitter);};
  if(admin){
    $('#user-form').onsubmit=e=>{e.preventDefault();return action(async()=>{
      const invited=await api('/api/team-invites','POST',Object.fromEntries(new FormData(e.target)));e.target.reset();
      $('#team-invite-result').innerHTML=`<div class="notice-block good"><strong>Invitation ready for ${esc(invited.name)}.</strong><p>Send this link privately to ${esc(invited.email)}. It works once and expires in three days. No email has been sent.</p><label class="field">Invitation link<input id="team-invite-link" readonly value="${esc(invited.url)}" onclick="this.select()"></label>${button('Copy invitation link','copy-invite','secondary')}</div>`;
    },e.submitter);};
    $('#google-client-form').onsubmit=e=>{e.preventDefault();return action(async()=>{
      const file=e.target.elements.credentials.files[0];if(!file||file.size>25000)throw new Error('Choose the Google client JSON file, smaller than 25 KB.');
      await api('/api/google/configure','POST',{credentials:await file.text()});e.target.reset();await refreshSession();await settingsView();notice('Google setup saved. Now connect the team account.');
    },e.submitter);};
  }
}
function settingsValues(){return Object.fromEntries([...document.querySelectorAll('[data-setting]')].map(el=>[el.dataset.setting,el.value]));}

window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-action]');if(!b)return;
  const a=b.dataset.action;if(a==='dismiss-notice'){$('#notice').hidden=true;return;}
  action(async()=>{
    if(await productionAction(a,b))return;
    if(a==='logout'){await api('/api/logout','POST',{});location.reload();return;}
    if(a==='start'){await startDialog(b.dataset.mode);return;}
    if(a==='close-modal'){$('dialog.modal').close();$('dialog.modal').remove();return;}
    if(a==='confirm-external'){if(!$('#external-checked').checked)throw new Error('Complete the test on the other platform, then tick the confirmation.');await save();await api('/api/webinars/'+w.id+'/external-confirm','POST',{});await reloadProduction();return;}
    if(a==='create-review'){await save();const r=await api('/api/webinars/'+w.id+'/question-review','POST',{});reviewLinks.set(w.id,r.url);await reloadProduction();return;}
    if(a==='copy-review'){await navigator.clipboard.writeText(reviewLinks.get(w.id));notice('Review link copied.');return;}
    if(a==='refresh-review'){await save();await reloadProduction();return;}
    if(a==='revoke-review'){await api('/api/webinars/'+w.id+'/revoke-review','POST',{id:b.dataset.id});await reloadProduction();return;}
    if(a==='apply-review'){collect();const r=w.questionReviews.find(x=>x.id===b.dataset.id);w.data.questions=r.response.questions.map((q,i)=>({...q,field:'q'+(i+1)}));editor();markDirty();notice('Feedback added to the editor. Check it before saving.');return;}
    if(a==='delete-webinar'){const target=await api('/api/webinars/'+b.dataset.id);app.insertAdjacentHTML('beforeend',`<dialog class="modal" aria-labelledby="delete-title"><h2 id="delete-title">Remove this webinar?</h2><p><strong>${esc(plain(target.data.title)||'Untitled webinar')}</strong> will move to Hidden webinars. You can restore it there or delete its Zoom session later.</p><p>Existing Google files and any published landing page will stay in place.</p>${target.zoom_event_id?'<label class="check-row"><input id="delete-zoom" type="checkbox"><span>Also delete its webinar in Zoom. Registrations and access to the session will stop, and Zoom may send cancellation emails. This can’t be undone.</span></label>':''}<div class="modal-actions">${button('Keep webinar','close-modal','secondary')}${button('Remove','confirm-delete','danger',`data-id="${target.id}"`)}</div></dialog>`);$('dialog.modal').showModal();return;}
    if(a==='confirm-delete'){await api('/api/webinars/'+b.dataset.id+'/delete','POST',{confirm:b.dataset.id,deleteZoom:!!$('#delete-zoom')?.checked});$('dialog.modal').close();$('dialog.modal').remove();await home();notice('Webinar removed from the saved list.');return;}
    if(a==='add-question'){collect();w.data.questions.push({field:'q'+(w.data.questions.length+1),title:'',options:[]});markDirty();editor();return;}
    if(a==='remove-question'){collect();w.data.questions.splice(Number(b.dataset.index),1);markDirty();editor();return;}
    if(a==='image-import'){
     const link=document.querySelector(`[data-image-link="${b.dataset.key}"]`),help=document.querySelector(`[data-quality="${b.dataset.key}"]`);
     if(!link?.value.trim())throw new Error('Paste an image link first.');collect();if(help)help.textContent='Loading the photo…';
     try{const r=await api('/api/webinars/'+w.id+'/image-import','POST',{url:link.value.trim()});await checkImage(r.url);assign(b.dataset.key,r.url);pendingImageLinks.delete(imageLinkKey(b.dataset.key));await save();editor();notice('Image loaded and saved.');}
     catch(e){if(help){help.textContent=e.message;help.classList.add('image-import-error');}throw e;}return;
    }
    if(a==='speaker-import'||a==='speaker-text'){collect();const i=Number(b.dataset.index),r=await api('/api/webinars/'+w.id+'/speaker-import','POST',{url:w.data.speakers[i].profileUrl,text:a==='speaker-text'?document.querySelector(`[data-profile-text="${i}"]`).value:''});for(const k of ['name','title','company','image','bio'])if(r[k])w.data.speakers[i][k]=r[k];await save();editor();notice(r.note||'Speaker details added. Check the name, role and company before publishing.');return;}
    if(a==='prepare-zoom'){await save();if(!['zoom-ready','practice-ready','registration-ready','published'].includes(w.status))await api('/api/webinars/'+w.id+'/zoom','POST',{});await api('/api/webinars/'+w.id+'/activate','POST',{});w=await api('/api/webinars/'+w.id);editor();notice('The webinar is ready to accept registrations.');return;}
    if(a==='automatic-test'||a==='remove-test'){await run(a);notice(a==='automatic-test'?'Registration check passed. Check your inbox for the confirmation email.':'Your test registration has been removed.');return;}
    if(a==='toggle-hidden'){hiddenView=!hiddenView;await home();return;}
    if(a==='restore-webinar'){await api('/api/webinars/'+b.dataset.id+'/restore','POST',{});await home();notice('Webinar restored to your saved list.');return;}
    if(a==='filter'){filter=b.dataset.filter;await home();return;}
    if(a==='open'){location.hash='webinar/'+b.dataset.id+'/'+b.dataset.step;return;}
    if(a==='stage'){await save();step=stageSteps(b.dataset.stage)[0][0];history.replaceState(null,'','#webinar/'+w.id+'/'+step);editor();window.scrollTo({top:0,behavior:'instant'});return;}
    if(a==='step'){const infer=step==='brief'&&b.dataset.step==='design'&&!w.data.topics.length;await save();if(infer&&w.data.copy){const points=copyTopics(w.data.copy);if(points.length){w.data.topics=points;await api('/api/webinars/'+w.id,'PATCH',{data:w.data,revision:w.revision});w=await api('/api/webinars/'+w.id);}else if(session.features.copySuggestions){await api('/api/webinars/'+w.id+'/topics','POST',{});w=await api('/api/webinars/'+w.id);}}step=b.dataset.step;history.replaceState(null,'','#webinar/'+w.id+'/'+step);editor();window.scrollTo({top:0,behavior:'instant'});return;}
    if(a==='save'){await save();notice('Changes saved.');return;}
    if(a==='clone'||a==='live'){await save();const n=await api('/api/webinars/'+w.id+'/clone','POST',{live:a==='live'});location.hash='webinar/'+n.id+'/brief';return;}
    if(a==='template'){collect();w.data.template=b.dataset.template;const count=w.data.template==='panel'?3:2;w.data.speakers=Array.from({length:count},(_,i)=>w.data.speakers[i]||{});await save();editor();return;}
    if(a==='add-speaker'){collect();if(w.data.speakers.length>=4)return;w.data.speakers.push({});markDirty();editor();return;}
    if(a==='preview'){await save();$('iframe.preview').src='/preview/'+w.id+'/?v='+Date.now();return;}
    if(a==='mobile'||a==='desktop'){$('iframe.preview').classList.toggle('mobile',a==='mobile');return;}
    if(a==='read-doc'){const r=await api('/api/source','POST',{url:$('[data-field=sourceDoc]').value});$('[data-field=sourceText]').value=r.text;await run('import',{source:r.text});return;}
    if(a==='import'){await run('import',{source:$('[data-field=sourceText]').value});return;}
    if(a==='questions'||a==='topics'){await run(a);return;}
    if(a==='apply-import'||a==='apply-questions'||a==='apply-topics'){const value=w.artifacts.find(x=>x.id===b.dataset.id).data;if(a==='apply-import'){for(const k of ['title','tagline','copy','bodyTitle','topics'])w.data[k]=value[k];if(value.speakers?.length)w.data.speakers=value.speakers.map((person,i)=>({...w.data.speakers[i],...person,image:person.image||w.data.speakers[i]?.image||''}));}else if(a==='apply-topics')w.data.topics=value.topics;else w.data.questions=value.questions.map((q,i)=>({...q,field:'q'+(i+1)}));editor();await save();notice('Added to your draft.');return;}
    if(a==='email-confirmed'){
      await run(a,{revision:w.revision,lobbyPage:$('#lobby-page').value,lobbyText:$('#lobby-text').value,
       nativeGuest:$('#native-guest').checked,signedOut:$('#guest-tested').checked});return;
    }
    if(['zoom','activate','verify','publish','publish-practice','tracking'].includes(a)){await run(a,a==='tracking'?{clientFolder:$('#tracking-folder')?.value||''}:{});return;}
    if(a==='copy-invite'){await navigator.clipboard.writeText($('#team-invite-link').value);notice('Invitation link copied. Send it privately to your colleague.');return;}
    if(a==='copy-google-callback'){await navigator.clipboard.writeText($('#google-callback').value);notice('Google redirect address copied.');return;}
    if(a==='settings-save'){await api('/api/settings','POST',settingsValues());await refreshSession();await settingsView();notice('Connection settings saved.');return;}
    if(a==='google-connect'){if(w&&dirty)await save();const r=await api('/api/connect/google','POST',{});location.href=r.url;return;}
    if(a==='connections'){
      $('#connection-results').innerHTML='<p>Checking services…</p>';const r=await api('/api/connections/check','POST',{});
      const labels={zoom:'Zoom',github:'Page publishing',google:'Google Docs, Slides and Sheets',openai:'Drafting service'};
      $('#connection-results').innerHTML=Object.entries(r).map(([key,value])=>`<p class="service-result ${value.ok?'good':'pending'}"><strong>${labels[key]||key}:</strong> ${value.ok?(key==='github'&&!value.write?'Connected, but publishing permission is missing.':key==='google'&&value.email?'Working for the team as '+esc(value.email)+'.':'Working.'):key==='google'?esc(value.error||'The team’s Google connection needs attention in Settings.'):key==='openai'?'Not connected.':esc(value.error||'Couldn’t connect. Check the connection settings.')}</p>`).join('');
      if(r.zoom.hubs?.length)$('#zoom-hubs').innerHTML=r.zoom.hubs.map(h=>`<option value="${esc(h.hub_id)}">${esc(h.name)}</option>`).join('');return;
    }
  },b);
});
async function navigate(){
  clearTimeout(pollTimer);if(w&&dirty)await save();if(!session.user){loginView(session.setup);return;}
  const route=location.hash.slice(1);if(route==='settings'){w=null;await settingsView();return;}
  if(route.startsWith('webinar/')){const [,id,target]=route.split('/');step=steps.some(([key])=>key===target)?target:'brief';w=await api('/api/webinars/'+id);setProduction(await api('/api/webinars/'+id+'/production'));editor();return;}
  await home();
}
window.addEventListener('hashchange',()=>action(navigate));
try{await refreshSession();if(location.hash.startsWith('#account-setup='))await accountSetupView(location.hash.slice(15));else await navigate();const googleResult=new URLSearchParams(location.search).get('google');if(googleResult){history.replaceState(null,'',location.pathname+location.hash);notice(googleResult==='connected'?'Google is connected for the team. Private documents and Drive exports are ready.':'Google connection cancelled. The previous connection, if any, is unchanged.',googleResult!=='connected');}}
catch(e){app.innerHTML='<section class="login"><h1>The app couldn’t open</h1><p>'+esc(e.message)+'</p><a href="/">Reload Studio</a></section>';}
