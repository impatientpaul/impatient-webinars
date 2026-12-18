import {HttpError,hash,b64,now} from './util.mjs';
import {passwordHash} from './auth.mjs';

// Administrators issue a private, single-use link; colleagues choose their own password.
// The URL fragment never reaches server access logs. Only its SHA-256 hash is stored.
export async function inviteTeamMember(env,user,data,origin){
  if(user?.role!=='admin')throw new HttpError(403,'Only an administrator can invite a colleague.');
  const email=String(data.email||'').trim().toLowerCase(),name=String(data.name||'').trim();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)throw new HttpError(400,'Enter your colleague’s email address.');
  if(!name||name.length>100)throw new HttpError(400,'Enter your colleague’s name using 100 characters or fewer.');
  const existing=await env.DB.prepare('SELECT password,disabled FROM users WHERE email=?').bind(email).first();
  if(existing&&(existing.password!=='!pending-setup'||existing.disabled))throw new HttpError(409,'This colleague already has an account. They can sign in with their existing password.');
  const token=b64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''),expires=Date.now()+72*3600000;
  const results=await env.DB.batch([
    env.DB.prepare("INSERT INTO users VALUES(?,?, 'editor', '!pending-setup',0,?) ON CONFLICT(email) DO NOTHING").bind(email,name,now()),
    env.DB.prepare("INSERT INTO account_setups(token_hash,email,expires,created_at) SELECT ?,email,?,? FROM users WHERE email=? AND password='!pending-setup' AND disabled=0 ON CONFLICT(email) DO UPDATE SET token_hash=excluded.token_hash,expires=excluded.expires,created_at=excluded.created_at").bind(await hash(token),expires,now(),email)
  ]);
  if(results[1].meta.changes!==1)throw new HttpError(409,'This colleague already has an account. They can sign in with their existing password.');
  return {email,name,url:origin+'/#account-setup='+token,expires};
}
async function setupRecord(env,token){
  if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))throw new HttpError(410,'This setup link has expired or has already been used.');
  const digest=await hash(token);
  const record=await env.DB.prepare('SELECT u.email,u.name FROM account_setups a JOIN users u ON u.email=a.email WHERE a.token_hash=? AND a.expires>? AND u.disabled=0').bind(digest,Date.now()).first();
  if(!record)throw new HttpError(410,'This setup link has expired or has already been used.');
  return {...record,digest};
}
export async function accountSetupInfo(env,token){const {email,name}=await setupRecord(env,token);return {email,name};}
export async function completeAccountSetup(env,data){
  const record=await setupRecord(env,data.token);
  if(typeof data.password!=='string'||data.password.length>256)throw new HttpError(400,'Use a password between 14 and 256 characters.');
  const password=await passwordHash(data.password),at=Date.now();
  const name=typeof data.name==='string'&&data.name.trim()?data.name.trim().slice(0,100):record.name;
  // D1 batches are transactions. A second redemption can't update the password
  // or revoke sessions after the first has consumed the setup link.
  const results=await env.DB.batch([
    env.DB.prepare('UPDATE users SET password=?,name=? WHERE email=? AND disabled=0 AND EXISTS(SELECT 1 FROM account_setups WHERE token_hash=? AND email=users.email AND expires>?)').bind(password,name,record.email,record.digest,at),
    env.DB.prepare('DELETE FROM sessions WHERE email=? AND EXISTS(SELECT 1 FROM account_setups WHERE token_hash=? AND email=sessions.email AND expires>?)').bind(record.email,record.digest,at),
    env.DB.prepare('DELETE FROM account_setups WHERE token_hash=?').bind(record.digest)
  ]);
  if(results[0].meta.changes!==1)throw new HttpError(410,'This setup link has expired or has already been used.');
  return {email:record.email};
}
