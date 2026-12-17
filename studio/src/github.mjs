import {HttpError,safeFetch,parseJson,hash,now,audit,b64} from './util.mjs';
import {settings} from './store.mjs';
import {render} from './render.mjs';
import {publicImage,assetBytes,imageExtension} from './assets.mjs';
import {parseHTML} from 'linkedom';

const repo = '/repos/impatientpaul/impatient-webinars';
export async function github(env,path,method='GET',data) {
  const s = await settings(env);
  if (!s.githubToken) throw new HttpError(503,'Connect GitHub in Settings first.');
  const r = await safeFetch('https://api.github.com'+path, {
    method,
    headers:{authorization:'Bearer '+s.githubToken,accept:'application/vnd.github+json','user-agent':'Impatient-Webinar-Studio','content-type':'application/json','x-github-api-version':'2022-11-28'},
    body:data?JSON.stringify(data):undefined
  });
  const j = await parseJson(r);
  if (!r.ok) {
    const e = new HttpError(r.status===409||r.status===422?409:502,'GitHub could not complete this step. '+(j.message||''));
    e.upstreamStatus=r.status;
    throw e;
  }
  return j;
}

export async function reserveNumber(env,w) {
  const files = await github(env,repo+'/contents/');
  const highest = Math.max(97,...files.map(f=>/^webinar(\d+)$/.exec(f.name)?.[1]||0).map(Number));
  const existing = await env.DB.prepare('SELECT number FROM publication_reservations WHERE webinar_id=?').bind(w.id).first();
  if (existing) return existing.number;
  for (let n=highest+1;n<highest+1000;n++) {
    try {
      await env.DB.prepare('INSERT INTO publication_reservations VALUES (?,?,?)').bind(n,w.id,now()).run();
      return n;
    } catch(e) { if (!String(e).includes('UNIQUE')) throw e; }
  }
  throw new HttpError(409,'A webinar number could not be reserved.');
}

export async function pageFiles(env,w,origin,number) {
  const {document} = parseHTML(render(w,{origin}));
  const resources = new Map();
  for (const el of document.querySelectorAll('img[src],script[src],link[rel="stylesheet"],link[rel*="icon"]')) {
    const attr = el.hasAttribute('src')?'src':'href';
    const url = new URL(el.getAttribute(attr),origin);
    const kind = el.localName==='script'?'script':el.getAttribute('rel')==='stylesheet'?'style':'image';
    if (!resources.has(url.href)) resources.set(url.href,{url,kind,els:[]});
    resources.get(url.href).els.push({el,attr});
  }
  const files = [];
  for (const resource of resources.values()) {
    const {url,kind,els} = resource;
    let response;
    if (url.origin===origin) {
      if (url.pathname.startsWith('/api/files/')) {
        const f = await env.DB.prepare('SELECT * FROM files WHERE id=? AND complete=1 AND webinar_id=?').bind(url.pathname.split('/').pop(),w.id).first();
        if (!f || kind!=='image' || !f.mime.startsWith('image/')) throw new HttpError(400,'A page image is missing or belongs to another webinar.');
        const object = await env.FILES.get(f.key);
        if (!object) throw new HttpError(400,'A page image could not be read.');
        response = new Response(object.body,{headers:{'content-type':f.mime}});
      } else {
        if (!/^\/(template-assets\/|brand\/|registration\.js$)/.test(url.pathname)) throw new HttpError(400,'An unexpected page asset was found.');
        response = await env.ASSETS.fetch(url.href);
      }
    } else {
      if (kind!=='image') throw new HttpError(400,'Page scripts and styles must come from Studio.');
      response = await publicImage(url.href);
    }
    let bytes = await assetBytes(response);
    const extension = kind==='image'?imageExtension(bytes):kind==='style'?'css':'js';
    const local = 'assets/'+(await hash(url.href)).slice(0,16)+'.'+extension;
    for (const {el,attr} of els) el.setAttribute(attr,local);
    if (kind==='style') {
      const css = new TextDecoder().decode(bytes).replace(/url\(['"]?(?:\/?assets\/)?playfair-bold-italic\.ttf['"]?\)/g,'url(playfair-bold-italic.ttf)');
      bytes = new TextEncoder().encode(css);
      const assetBase = origin+'/template-assets/'+w.data.template+'/assets/';
      files.push({path:`webinar${number}/assets/playfair-bold-italic.ttf`,bytes:await assetBytes(await env.ASSETS.fetch(assetBase+'playfair-bold-italic.ttf'))});
      files.push({path:`webinar${number}/assets/Playfair-OFL.txt`,bytes:await assetBytes(await env.ASSETS.fetch(assetBase+'Playfair-OFL.txt'))});
    }
    files.push({path:`webinar${number}/`+local,bytes});
  }
  files.push({path:`webinar${number}/index.html`,bytes:new TextEncoder().encode('<!doctype html>\n'+document.documentElement.outerHTML)});
  files.push({path:`webinar${number}/.studio.json`,bytes:new TextEncoder().encode(JSON.stringify({webinar_id:w.id}))});
  return [...new Map(files.map(x=>[x.path,x])).values()];
}

export async function checkFolderOwnership(env,treeSha,number,webinarId) {
  const root = await github(env,repo+'/git/trees/'+treeSha);
  const folder = root.tree.find(x=>x.path==='webinar'+number);
  if (!folder) return;
  const children = await github(env,repo+'/git/trees/'+folder.sha);
  const marker = children.tree.find(x=>x.path==='.studio.json');
  if (marker) {
    const blob = await github(env,repo+'/git/blobs/'+marker.sha);
    try {
      const owner = JSON.parse(atob(blob.content.replace(/\s/g,'')));
      if (owner.webinar_id===webinarId) return;
    } catch { /* A corrupt marker never authorises an overwrite. */ }
  }
  throw new HttpError(409,'That webinar number was published by another process. No existing page was changed. Ask the Studio administrator to reconcile the number.');
}

export async function publish(env,w,origin,who) {
  if (w.mode!=='live') throw new HttpError(400,'Practice pages never use webinar numbers.');
  if (!w.data.registrationTest) throw new HttpError(409,'Complete and verify a test registration first.');
  if (!w.data.emailConfirmed) throw new HttpError(409,'Confirm the tester received their Zoom email first.');
  if (!['registration-ready','published'].includes(w.status)) throw new HttpError(409,'Open registration and finish testing before publishing.');
  const number = w.number||await reserveNumber(env,w);
  const files = await pageFiles(env,w,origin,number);
  const tree = [];
  for (const f of files) {
    const blob = await github(env,repo+'/git/blobs','POST',{content:b64(f.bytes),encoding:'base64'});
    tree.push({path:f.path,mode:'100644',type:'blob',sha:blob.sha});
  }
  let commit;
  for (let attempt=0;attempt<3;attempt++) {
    const head = await github(env,repo+'/git/ref/heads/main');
    const old = await github(env,repo+'/git/commits/'+head.object.sha);
    await checkFolderOwnership(env,old.tree.sha,number,w.id);
    const t = await github(env,repo+'/git/trees','POST',{base_tree:old.tree.sha,tree});
    commit = await github(env,repo+'/git/commits','POST',{message:`Publish webinar${number}: ${w.data.title.replace(/\*/g,'')}`,tree:t.sha,parents:[head.object.sha]});
    try {
      await github(env,repo+'/git/refs/heads/main','PATCH',{sha:commit.sha,force:false});
      break;
    } catch(e) { if(e.status!==409||attempt===2) throw e; }
  }
  await env.DB.prepare('UPDATE webinars SET number=?,status=?,updated_at=?,revision=revision+1 WHERE id=?').bind(number,'published',now(),w.id).run();
  await audit(env,who,w.id,'published',{number,commit:commit.sha});
  return {url:`https://www.impatient.health/webinars/webinar${number}/`,commit:commit.sha,state:'Publishing — GitHub Pages may take a few minutes.'};
}
