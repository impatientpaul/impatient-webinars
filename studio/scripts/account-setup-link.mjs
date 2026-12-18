import {randomBytes,createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';

const email=String(process.argv[2]||'').trim().toLowerCase();
if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new Error('Pass the email of an existing Studio user.');
const origin=process.argv[3]||'https://impatient-webinar-studio.paulsimms.workers.dev';
if(new URL(origin).protocol!=='https:')throw new Error('Use the HTTPS Studio origin.');
const token=randomBytes(32).toString('base64url'),digest=createHash('sha256').update(token).digest('hex');
const expires=Date.now()+60*60*1000,quote=value=>"'"+String(value).replace(/'/g,"''")+"'";
const sql=`INSERT INTO account_setups(token_hash,email,expires,created_at) SELECT ${quote(digest)},email,${expires},${quote(new Date().toISOString())} FROM users WHERE email=${quote(email)} AND disabled=0 ON CONFLICT(email) DO UPDATE SET token_hash=excluded.token_hash,expires=excluded.expires,created_at=excluded.created_at;\n`;
await mkdir('.local',{recursive:true,mode:0o700});
await writeFile('.local/account-setup.sql',sql,{mode:0o600});
await writeFile('.local/account-setup.json',JSON.stringify({email,expires,url:origin+'/#account-setup='+token}),{mode:0o600});
console.log('Prepared .local/account-setup.sql and a private, one-hour setup link in .local/account-setup.json. Apply the SQL to the Studio database before sharing the link privately with that account’s owner. No user or permission is created by this script.');
