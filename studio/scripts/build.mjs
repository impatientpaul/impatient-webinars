import {mkdir,readFile,writeFile,cp,rm} from 'node:fs/promises';
import {build} from 'esbuild';
import {buildArchive} from './build-archive.mjs';
const templates={};await mkdir('src/generated',{recursive:true});await rm('dist',{recursive:true,force:true});await mkdir('dist',{recursive:true});await cp('public','dist',{recursive:true});
for(const type of ['panel','fireside','debate']){templates[type]=await readFile('templates/'+type+'/index.html','utf8');await cp('templates/'+type,'dist/template-assets/'+type,{recursive:true});const css=await readFile('templates/'+type+'/style.css','utf8');await writeFile('dist/template-assets/'+type+'/style.css',css.replace(/url\((['"]?)\/assets\//g,'url($1assets/'));}
await writeFile('src/generated/templates.mjs','export const templates='+JSON.stringify(templates)+';\n');
const archive=await buildArchive();
await build({entryPoints:['src/worker.mjs'],bundle:true,format:'esm',platform:'browser',target:'es2022',outfile:'.local/worker.mjs',external:['cloudflare:workers'],loader:{'.html':'text'}});
console.log('Built Studio, three preserved templates and '+archive.length+' dated webinar sources.');
