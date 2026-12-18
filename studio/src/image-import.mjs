import {publicImage,assetBytes,imageExtension} from './assets.mjs';
import {HttpError,uid,now} from './util.mjs';
export async function importImage(env,webinarId,url){
 const response=await publicImage(url),bytes=await assetBytes(response),ext=imageExtension(bytes);
 if(!['png','jpg','webp'].includes(ext))throw new HttpError(400,'Use a JPG, PNG or WebP image.');
 const id=uid(),name='imported-image.'+ext,key=webinarId+'/'+id+'/'+name,mime=ext==='jpg'?'image/jpeg':'image/'+ext;
 await env.FILES.put(key,bytes,{httpMetadata:{contentType:mime}});
 await env.DB.prepare('INSERT INTO files VALUES (?,?,?,?,?,?,?,?,1,?)').bind(id,webinarId,name,mime,bytes.length,'image',key,null,now()).run();return {id,url:'/api/files/'+id};
}
