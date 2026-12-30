import test from 'node:test';
import assert from 'node:assert/strict';
import {database,brief,webinar} from './helpers.mjs';
import {validateData} from '../src/domain.mjs';
import {setSetting,getWebinar} from '../src/store.mjs';
import {register,verifyRegistration} from '../src/zoom.mjs';

test('publication verification requires the question, consent and partner source saved in Zoom',async()=>{
  const original=globalThis.fetch;
  const env={DB:database(),SETTINGS_KEY:'verification-test-key'};
  for(const [key,value] of [['zoomAccount','verification-account'],['zoomClient','verification-client'],['zoomSecret','verification-secret']])await setSetting(env,key,value);
  let ticket=null;
  globalThis.fetch=async(url,init)=>{
    if(String(url).includes('/oauth/token'))return Response.json({access_token:'synthetic',expires_in:3600});
    if(init?.method==='POST'){
      const payload=JSON.parse(init.body);
      ticket={...payload.tickets[0],ticket_id:'verified-ticket',event_join_link:'https://events.zoom.us/ejl/private',authentication_method:'no_auth',registration_source:payload.registration_source};
      return Response.json({tickets:[ticket],errors:[]},{status:201});
    }
    if(String(url).endsWith('/tickets/verified-ticket'))return Response.json(ticket);
    return Response.json({tickets:ticket?[ticket]:[]});
  };
  try{
    const w=await webinar(env,validateData(brief));
    const input={first_name:'Test',last_name:'Person',email:'tester@example.com',organization:'Impatient',job_title:'Tester',country:'GB',answers:{q1:'For',q2:'Against'},marketing_consent:'Yes',tracking:{partner:'Partner A',utm_campaign:'launch'}};
    await register(env,w,input,{practiceEmail:input.email});
    ticket.registration_source='Wrong partner';
    await assert.rejects(()=>verifyRegistration(env,w,input.email),/tracking source/);
    assert.equal((await getWebinar(env,w.id)).data.registrationTest,undefined);
    ticket.registration_source='Partner A';
    const result=await verifyRegistration(env,w,input.email);
    assert.equal(result.tracking,true);
    assert.equal((await getWebinar(env,w.id)).data.registrationTest.questions,true);
  }finally{globalThis.fetch=original;}
});
