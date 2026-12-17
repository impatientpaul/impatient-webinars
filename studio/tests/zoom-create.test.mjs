import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from './helpers.mjs';
import {createEventOnce} from '../src/zoom-create.mjs';
test('Zoom creation reuses a saved event and refuses simultaneous duplicate requests',async()=>{
 const env={DB:database()},request={name:'Practice webinar'},id='practice';let release,calls=0;
 const create=async()=>{calls++;await new Promise(r=>release=r);return {event_id:'event-one'};};
 const first=createEventOnce(env,id,request,create);
 await new Promise(r=>setTimeout(r,10));
 await assert.rejects(createEventOnce(env,id,request,create),/won’t create a second/);
 release();assert.equal(await first,'event-one');
 assert.equal(await createEventOnce(env,id,request,create),'event-one');assert.equal(calls,1);
 await assert.rejects(createEventOnce(env,id,{name:'Changed'},create),/different event details/);
});
test('a lost event-creation response is not automatically submitted again',async()=>{
 const env={DB:database()};let calls=0;const create=async()=>{calls++;throw new Error('Lost response');};
 await assert.rejects(createEventOnce(env,'practice',{},create),/Lost response/);
 await assert.rejects(createEventOnce(env,'practice',{},create),/won’t create a second/);
 assert.equal(calls,1);
});
