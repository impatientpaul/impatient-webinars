import {HttpError,hash} from './util.mjs';
import {passwordHash} from './auth.mjs';

// Links are provisioned by the operator, only for an existing Studio account.
// The URL fragment never reaches server access logs. Only its SHA-256 hash is stored.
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
