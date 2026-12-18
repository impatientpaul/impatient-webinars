import {HttpError,plain} from './util.mjs';

const string={type:'string',minLength:1};
const object=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
export const regularPrepSchema=object({
  openingScript:{type:'string',minLength:200,maxLength:2000},
  sections:{type:'array',minItems:3,maxItems:3,items:object({title:string,questions:{type:'array',minItems:3,maxItems:5,items:{type:'string',minLength:15,maxLength:500}}})},
  timingChanges:{type:'array',maxItems:6,items:object({slot:{type:'string',enum:['introduction','part1','part2','part3','questions','close']},minutes:{type:'number'},evidence:string})},
  issues:{type:'array',maxItems:5,items:object({description:string,evidence:string})}
});

// Generated cues name agenda sections. Timing, speaker ownership and whether
// results are shown must never be invented by the drafting model.
export function regularPollCues(polls,pack){
  if(!pack?.agenda||pack.agenda.length!==6)return polls;
  const sections=pack.agenda.slice(1,4),middle=Math.max(1,polls.length-2);
  return polls.map((poll,i)=>{
    let cue;
    if(i===0)cue='During the introduction, after the speaker introductions.';
    else if(i===polls.length-1)cue='During audience Q&A, before the closing thanks.';
    else{
      const selected=/^part([123])$/.exec(poll.cue?.trim()||'');
      const index=selected?Number(selected[1])-1:Math.min(2,Math.floor((i-1)*3/middle));
      cue='During '+sections[index].section+'.';
    }
    return {...poll,cue};
  });
}

// The standard running order is a product rule, not a language-model decision.
// Polls belong within those sections and never become extra five-minute slots.
export function regularSessionPack(w,content,notes=''){
  const duration=Number(w.data.duration),host=w.data.host.name;
  if(content.sections?.length!==3)throw new HttpError(502,'The draft needs three discussion sections. Your earlier version is safe.');
  const minutes={introduction:Math.min(5,Math.max(3,Math.floor(duration/6))),questions:Math.min(5,Math.max(2,Math.floor(duration/8))),close:2};
  const explicit=new Set();
  for(const change of content.timingChanges||[]){
    if(!change.evidence?.trim()||!notes.includes(change.evidence)||!Number.isInteger(change.minutes)||change.minutes<1||change.minutes>duration)throw new HttpError(502,'A timing change wasn’t supported by the prep-call notes. Your earlier version is safe.');
    if(explicit.has(change.slot))throw new HttpError(502,'The draft contains conflicting timing changes. Your earlier version is safe.');
    minutes[change.slot]=change.minutes;explicit.add(change.slot);
  }
  if(minutes.close>3)throw new HttpError(502,'The close must be no longer than three minutes. Your earlier version is safe.');
  const slots=['part1','part2','part3'],open=slots.filter(k=>!explicit.has(k));
  let remaining=duration-Object.values(minutes).reduce((a,b)=>a+b,0);
  if(remaining<open.length||(!open.length&&remaining!==0))throw new HttpError(502,'The agreed timings don’t fit the webinar duration. Your earlier version is safe.');
  open.forEach((key,i)=>{const amount=Math.floor(remaining/(open.length-i));minutes[key]=amount;remaining-=amount;});
  const agenda=[{minutes:minutes.introduction,section:'Introduction',lead:host,purpose:'Welcome, logistics, speaker introductions and first live poll.'},
    ...content.sections.map((s,i)=>({minutes:minutes['part'+(i+1)],section:s.title,lead:'All',purpose:s.questions.join('\n')})),
    {minutes:minutes.questions,section:'Audience Q&A',lead:'All',purpose:'Questions from the audience. Final next-steps poll before the close.'},
    {minutes:minutes.close,section:'Outro & thanks',lead:host,purpose:'Thank the panellists and audience.'}];
  const opening=plain(content.openingScript),closing='Thank you to our panellists and everyone who joined us today. That brings our conversation to a close.';
  const guideParts={openingScript:opening,speakerIntroductions:w.data.speakers.map(s=>[s.name,s.title,s.company,s.bio].filter(Boolean).join('. ')).join('\n\n'),sectionHandovers:content.sections.map(s=>s.title+'\n'+s.questions.join('\n')).join('\n\n'),audienceQuestionCues:'What would you like to ask the panel? Please put your questions in the chat.',closingScript:closing,producerChecklist:[],runningLate:'Keep the final two minutes for thanks. Shorten the remaining follow-up questions if needed.'};
  const issues=(content.issues||[]).filter(x=>x.evidence?.trim()&&notes.includes(x.evidence)).map(x=>x.description);
  return {title:plain(w.data.title),agenda,slides:[{title:'Welcome',body:[],notes:'Play the usual welcome introduction.'},{title:plain(w.data.title),body:[w.data.tagline],notes:''},{title:'Host',body:[host],notes:''},{title:'Panellists',body:w.data.speakers.map(s=>s.name),notes:''},{title:'Registration questions',body:[],notes:'Use actual registration results when available.'},{title:'Panellists',body:w.data.speakers.map(s=>s.name),notes:''},{title:'Thank you',body:[],notes:''}],guideParts,facilitatorGuide:opening+'\n\n'+guideParts.sectionHandovers,questions:content.sections.flatMap(s=>s.questions),polls:[],issues};
}
