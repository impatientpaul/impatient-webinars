export const steps=[['brief','Webinar details'],['design','Speakers & images'],['registration','Registration form'],['publish','Test & publish'],['tracking','Partner links'],['prep-draft','Agenda document'],['prep-final','Documents and slides'],['polls','Live poll questions'],['report','Report & follow-up']];
export const stages=[['landing','Landing page'],['agenda','Draft agenda'],['prepare','Final preparation'],['after','After the webinar']];
export const stageFor=step=>step==='prep-draft'?'agenda':['prep-final','polls'].includes(step)?'prepare':step==='report'?'after':'landing';
export const stageSteps=stage=>steps.filter(([key])=>stageFor(key)===stage);

export function readSession(data){
  return {...data,templates:Array.isArray(data.templates)?data.templates:[],features:data.features||{},csrf:data.user?.csrf||data.csrf};
}

export async function signInSession(request,credentials){
  await request('/api/login','POST',credentials);
  // Login returns identity and a cookie. Fetch the full session so templates and
  // feature availability are retained on the first visit as well as on refresh.
  return readSession(await request('/api/session'));
}

export function progressFor(w){
  const tested=!!(w.registrationTest||w.data?.registrationTest?.guest);
  const emailed=!!(w.emailConfirmed||(w.data?.emailConfirmed&&Date.now()-Date.parse(w.data?.launchCheck?.at)<=86400000));
  if(w.status==='closed')return {label:'Zoom event deleted',step:'brief',tone:'neutral'};
  if(w.status==='published')return {label:'Published',step:'publish',tone:'good'};
  if(tested&&emailed)return {label:w.mode==='practice'?'Registration tested':'Ready to publish',step:'publish',tone:'good'};
  if(['practice-ready','registration-ready'].includes(w.status))return {label:'Ready to test registration',step:'publish',tone:'pending'};
  if(w.status==='zoom-ready')return {label:'Zoom event created',step:'publish',tone:'pending'};
  if(w.status==='zoom-draft')return {label:'Zoom setup incomplete',step:'publish',tone:'pending'};
  return {label:'Draft',step:'brief',tone:'neutral'};
}

export function jobLabel(type){return ({'audience-load':'Loading Zoom results','prep-draft':'Drafting the agenda','prep-final':'Creating the session pack','poll-draft':'Drafting live polls','event-report':'Preparing the report',zoom:'Setting up Zoom',activate:'Opening registration',verify:'Checking registration',publish:'Publishing the webinar page','publish-practice':'Publishing the test page',questions:'Suggesting registration questions',import:'Reading your copy',tracking:'Creating tracking links',topics:'Reading the discussion points'})[type]||'Updating webinar';}

export function dateLabel(value,zone='Europe/London'){
  if(!value||!Number.isFinite(Date.parse(value)))return 'Date not set';
  return new Intl.DateTimeFormat('en-GB',{timeZone:zone,day:'numeric',month:'short',year:'numeric'}).format(new Date(value));
}
