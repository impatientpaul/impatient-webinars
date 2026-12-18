import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from './helpers.mjs';
import {hash} from '../src/util.mjs';
import {passwordHash,login,actor} from '../src/auth.mjs';
import {accountSetupInfo,completeAccountSetup,inviteTeamMember} from '../src/account-setup.mjs';

const token='S'.repeat(43);
async function fixture(){
 const env={DB:database()};
 for(const email of ['owner@example.com','editor@example.com'])await env.DB.prepare('INSERT INTO users VALUES(?,?,?,?,0,?)').bind(email,'Acceptance account',email.startsWith('owner')?'admin':'editor',await passwordHash('synthetic old password'),new Date().toISOString()).run();
 await env.DB.prepare('INSERT INTO account_setups VALUES(?,?,?,?)').bind(await hash(token),'owner@example.com',Date.now()+60000,new Date().toISOString()).run();
 for(const email of ['owner@example.com','editor@example.com'])await env.DB.prepare('INSERT INTO sessions VALUES(?,?,?,?)').bind(await hash(email),email,Date.now()+60000,'csrf-value').run();
 return env;
}
test('owner setup is single-use, preserves role and revokes only that account’s sessions',async()=>{
 const env=await fixture();
 assert.deepEqual(await accountSetupInfo(env,token),{email:'owner@example.com',name:'Acceptance account'});
 const result=await completeAccountSetup(env,{token,password:'synthetic new password',name:'Owner',email:'editor@example.com',role:'editor'});
 assert.equal(result.email,'owner@example.com');
 const owner=await env.DB.prepare('SELECT name,role FROM users WHERE email=?').bind('owner@example.com').first();
 assert.equal(owner.name,'Owner');assert.equal(owner.role,'admin');
 assert.equal((await env.DB.prepare('SELECT email FROM sessions').all()).results[0].email,'editor@example.com');
 await assert.rejects(()=>completeAccountSetup(env,{token,password:'a different synthetic password'}),e=>e.status===410);
 const req=new Request('https://studio.example/api/login',{method:'POST',headers:{'cf-connecting-ip':'127.0.0.1'}});
 assert.equal((await login(req,env,{email:'owner@example.com',password:'synthetic new password'})).user.role,'admin');
 await assert.rejects(()=>login(req,env,{email:'owner@example.com',password:'synthetic old password'}),e=>e.status===401);
 env.DB.sqlite.close();
});
test('invalid, expired and disabled-account setup links cannot change a password',async()=>{
 const env=await fixture();
 await assert.rejects(()=>completeAccountSetup(env,{token,password:'short'}),e=>e.status===400);
 assert.equal((await accountSetupInfo(env,token)).email,'owner@example.com');
 await assert.rejects(()=>accountSetupInfo(env,token.slice(1)+'x'),e=>e.status===410);
 await env.DB.prepare('UPDATE account_setups SET expires=0').run();
 await assert.rejects(()=>accountSetupInfo(env,token),e=>e.status===410);
 await env.DB.prepare('UPDATE account_setups SET expires=?').bind(Date.now()+60000).run();
 await env.DB.prepare('UPDATE users SET disabled=1 WHERE email=?').bind('owner@example.com').run();
 await assert.rejects(()=>completeAccountSetup(env,{token,password:'synthetic new password'}),e=>e.status===410);
 env.DB.sqlite.close();
});
test('editor sessions cannot change connections and writes require matching origin and CSRF',async()=>{
 const env=await fixture();
 const req=(path,headers={},method='POST')=>new Request('https://studio.example'+path,{method,headers:{cookie:'__Host-impatient-studio=editor@example.com',origin:'https://studio.example','x-csrf-token':'csrf-value',...headers}});
 assert.equal((await actor(req('/api/webinars'),env)).role,'editor');
 await assert.rejects(()=>actor(req('/api/settings'),env,{admin:true}),e=>e.status===403);
 await assert.rejects(()=>actor(req('/api/users'),env,{admin:true}),e=>e.status===403);
 await assert.rejects(()=>actor(req('/api/webinars',{origin:'https://other.example'}),env),e=>e.status===403);
 await assert.rejects(()=>actor(req('/api/webinars',{'x-csrf-token':'wrong'}),env),e=>e.status===403);
 env.DB.sqlite.close();
});

test('a colleague invitation creates an editor without an administrator-selected password',async()=>{
 const env=await fixture();try{
  const owner={email:'owner@example.com',role:'admin'},data={email:' NEW@example.com ',name:'New colleague',role:'admin',password:'should not be used'};
  await assert.rejects(()=>inviteTeamMember(env,{role:'editor'},data,'https://studio.example'),e=>e.status===403);
  const invite=await inviteTeamMember(env,owner,data,'https://studio.example');const token=new URL(invite.url).hash.slice(15);
  assert.equal(invite.email,'new@example.com');assert.ok(invite.expires>Date.now()+71*3600000);
  const user=await env.DB.prepare('SELECT * FROM users WHERE email=?').bind(invite.email).first();assert.equal(user.role,'editor');assert.equal(user.password,'!pending-setup');
  assert.ok(!JSON.stringify((await env.DB.prepare('SELECT * FROM account_setups').all()).results).includes(token));
  assert.equal((await accountSetupInfo(env,token)).name,'New colleague');
  const second=await inviteTeamMember(env,owner,data,'https://studio.example');
  await assert.rejects(()=>accountSetupInfo(env,token),e=>e.status===410);
  await completeAccountSetup(env,{token:new URL(second.url).hash.slice(15),password:'a new personal password',name:'My own name'});
  await assert.rejects(()=>inviteTeamMember(env,owner,data,'https://studio.example'),e=>e.status===409);
  const req=new Request('https://studio.example/api/login',{method:'POST',headers:{'cf-connecting-ip':'127.0.0.2'}});
  const signedIn=await login(req,env,{email:'new@example.com',password:'a new personal password'});assert.equal(signedIn.user.role,'editor');assert.equal(signedIn.user.name,'My own name');
  await assert.rejects(()=>inviteTeamMember(env,owner,{email:owner.email,name:'Override'},'https://studio.example'),e=>e.status===409);
 }finally{env.DB.sqlite.close();}
});
