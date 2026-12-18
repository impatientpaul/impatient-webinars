import {readFile,writeFile,mkdir,cp,stat,readdir} from 'node:fs/promises';
import {dirname,resolve,relative,sep} from 'node:path';
import {runInNewContext} from 'node:vm';
import {fileURLToPath} from 'node:url';
import {legacyArchiveEntry,htmlArchiveEntry} from '../src/archive-content.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url)),studio=resolve(root,'studio');
export async function buildArchive({copyAssets=true}={}){
 const script=await readFile(resolve(root,'script.js'),'utf8'),end=script.indexOf('\nconst match = window.location.pathname');
 if(end<0)throw new Error('The archive data in script.js could not be located.');
 // Read the repository's own data declarations, never downloaded scripts or HTML.
 const records=runInNewContext(script.slice(0,end)+'\nJSON.stringify(webinars)',Object.create(null),{timeout:1000});
 const assets=new Map();
 const asset=(source,base='.')=>{
  if(!source)return '';if(/^https:\/\//.test(source))return source;
  const path=resolve(root,base,source.replace(/^\//,'')),rel=relative(root,path).split(sep).join('/');
  if(rel.startsWith('../')||!/\.(?:png|jpe?g|webp)$/i.test(rel))throw new Error('Unsupported archive asset: '+source);
  if(rel.startsWith('studio/templates/'))return '/template-assets/'+rel.slice('studio/templates/'.length);
  assets.set(rel,path);return '/archive-assets/'+rel;
 };
 const entries=Object.entries(JSON.parse(records)).map(([number,data])=>legacyArchiveEntry(Number(number),data,source=>asset(source)));
 const folders=(await readdir(root)).filter(x=>/^webinar\d+$/.test(x));
 for(const folder of folders){
  const number=Number(folder.slice(7));if(entries.some(x=>x.number===number))continue;
  const html=await readFile(resolve(root,folder,'index.html'),'utf8');
  if(!html.includes('id="event-title"'))continue;
  entries.push(htmlArchiveEntry(number,html,source=>asset(source,folder)));
 }
 // webinar95 is still routed separately; its exact preserved page is the debate template.
 if(!entries.some(x=>x.number===95))entries.push(htmlArchiveEntry(95,await readFile(resolve(studio,'templates/debate/index.html'),'utf8'),source=>asset(source,'studio/templates/debate')));
 for(const [rel,path]of assets){await stat(path);if(copyAssets){const dest=resolve(studio,'dist/archive-assets',rel);await mkdir(dirname(dest),{recursive:true});await cp(path,dest);}}
 entries.sort((a,b)=>b.date.localeCompare(a.date)||b.number-a.number);
 await mkdir(resolve(studio,'src/generated'),{recursive:true});
 await writeFile(resolve(studio,'src/generated/archive.mjs'),'// Generated from the existing numbered landing pages.\nexport const webinarArchive='+JSON.stringify(entries)+';\n');
 return entries;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log('Prepared '+(await buildArchive()).length+' published webinar sources.');
