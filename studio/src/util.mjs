export class HttpError extends Error { constructor(status,message,code='request_failed'){super(message);this.status=status;this.code=code;} }
export const now=()=>new Date().toISOString();
export const uid=()=>crypto.randomUUID();
export const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...headers}});
export async function body(req,max=200000){const raw=await req.text();if(raw.length>max)throw new HttpError(413,'This request is too large.');try{return JSON.parse(raw);}catch{throw new HttpError(400,'The request could not be read. Please try again.');}}
export function text(v,max=10000){return typeof v==='string'?v.trim().slice(0,max):'';}
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const marked=s=>esc(s).replace(/\*([^*\n]+)\*/g,'<em>$1</em>').replace(/\n/g,'<br>');
export const plain=s=>String(s??'').replace(/\*/g,'');
export const b64=bytes=>{const a=new Uint8Array(bytes);let s='';for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(s);};
export const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
export async function hash(s){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))].map(b=>b.toString(16).padStart(2,'0')).join('');}
export async function seal(value,key){if(!key)throw new HttpError(503,'Secure settings storage has not been configured.');const k=await crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key)),{name:'AES-GCM'},false,['encrypt']);const iv=crypto.getRandomValues(new Uint8Array(12));const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},k,new TextEncoder().encode(JSON.stringify(value)));return b64(iv)+'.'+b64(data);}
export async function unseal(value,key){if(!value)return null;const [iv,data]=value.split('.');const k=await crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key)),{name:'AES-GCM'},false,['decrypt']);return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(iv)},k,unb64(data))));}
export async function safeFetch(url,init={},timeout=45000){return fetch(url,{...init,signal:init.signal||AbortSignal.timeout(timeout)});}
export const parseJson=async r=>{try{return await r.json()}catch{return {}}};
export async function assertOK(r,label){if(r.ok)return r;const v=await parseJson(r);throw new HttpError(r.status===429?429:502,`${label} could not complete this step${v.message?': '+text(v.message,250):'. Check the connection and try again.'}`);}
export async function audit(env,actor,webinar,action,details={}){await env.DB.prepare('INSERT INTO audit VALUES (?,?,?,?,?,?)').bind(uid(),actor,webinar||null,action,JSON.stringify(details),now()).run();}
export async function limited(env,key,max=20,seconds=60){const n=Math.floor(Date.now()/1000);await env.DB.prepare('INSERT INTO rate_limits VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN expires<? THEN 1 ELSE hits+1 END, expires=CASE WHEN expires<? THEN excluded.expires ELSE expires END').bind(key,n+seconds,n,n).run();const r=await env.DB.prepare('SELECT hits FROM rate_limits WHERE key=?').bind(key).first();if(r.hits>max)throw new HttpError(429,'Please wait a moment before trying again.');}
export function csv(rows){return rows.map(row=>row.map(v=>'"'+String(v??'').replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"').join(',')).join('\r\n');}
