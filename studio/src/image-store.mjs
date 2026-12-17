import {HttpError, uid, now} from './util.mjs';
import {imageExtension} from './assets.mjs';

const CHUNK = 512 * 1024, PART = 8 * 1024 * 1024, MAX = 15000000;
const asBytes = value => value instanceof Uint8Array ? value : new Uint8Array(value);

// Small page images use the existing D1 database. No video storage or R2 plan is required.
// The interface also permits switching to R2 later without changing saved image URLs.
export class ImageStore {
  constructor(db) { this.db = db; }
  async batch(statements) {
    if (this.db.batch) return this.db.batch(statements);
    for (const statement of statements) await statement.run();
  }
  async createMultipartUpload(key, options = {}) {
    const mime = options.httpMetadata?.contentType || '';
    if (!['image/png','image/jpeg','image/webp'].includes(mime)) throw new HttpError(400,'Upload a JPG, PNG or WebP image. Recording uploads aren’t part of this release.');
    const uploadId = uid();
    await this.db.prepare('INSERT INTO image_objects (key,upload_id,mime,created_at) VALUES (?,?,?,?)').bind(key,uploadId,mime,now()).run();
    return {key,uploadId};
  }
  resumeMultipartUpload(key, uploadId) {
    const store = this;
    async function check() {
      const object = await store.db.prepare('SELECT * FROM image_objects WHERE key=? AND upload_id=?').bind(key,uploadId).first();
      if (!object || object.complete) throw new HttpError(409,'This image upload is unavailable or already finished.');
      return object;
    }
    return {
      async uploadPart(partNumber, input) {
        await check();
        const bytes = asBytes(input);
        if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 2 || !bytes.length || bytes.length > PART) throw new HttpError(400,'Invalid image upload part.');
        const etag = [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
        const statements = [store.db.prepare('DELETE FROM image_chunks WHERE key=? AND part=?').bind(key,partNumber)];
        for (let offset=0,i=0;offset<bytes.length;offset+=CHUNK,i++) statements.push(store.db.prepare('INSERT INTO image_chunks VALUES (?,?,?,?)').bind(key,partNumber,i,bytes.slice(offset,offset+CHUNK)));
        statements.push(store.db.prepare('INSERT INTO image_parts VALUES (?,?,?,?) ON CONFLICT(key,part) DO UPDATE SET etag=excluded.etag,size=excluded.size').bind(key,partNumber,etag,bytes.length));
        await store.batch(statements);
        return {partNumber,etag};
      },
      async complete(parts) {
        const object = await check();
        const rows = (await store.db.prepare('SELECT * FROM image_parts WHERE key=? ORDER BY part').bind(key).all()).results;
        if (!Array.isArray(parts) || !rows.length || rows.length!==parts.length || rows.some((r,i)=>r.part!==i+1 || r.etag!==parts[i]?.etag || r.part!==parts[i]?.partNumber)) throw new HttpError(400,'The image upload is incomplete. Try uploading it again.');
        const size=rows.reduce((n,r)=>n+r.size,0);
        if (size>MAX) throw new HttpError(400,'Images must be below 15 MB.');
        const first=await store.db.prepare('SELECT data FROM image_chunks WHERE key=? AND part=1 AND chunk=0').bind(key).first();
        const extension=imageExtension(asBytes(first.data));
        const expected={jpg:'image/jpeg',png:'image/png',webp:'image/webp'}[extension];
        if (!expected || expected!==object.mime) throw new HttpError(400,'This file isn’t a valid image of the selected type.');
        await store.db.prepare('UPDATE image_objects SET size=?,complete=1 WHERE key=?').bind(size,key).run();
        return {key,size};
      }
    };
  }
  async head(key) {
    const row=await this.db.prepare('SELECT key,size,mime FROM image_objects WHERE key=? AND complete=1').bind(key).first();
    return row?{key:row.key,size:row.size,httpMetadata:{contentType:row.mime}}:null;
  }
  async get(key) {
    const metadata=await this.head(key);
    if (!metadata) return null;
    const rows=(await this.db.prepare('SELECT data FROM image_chunks WHERE key=? ORDER BY part,chunk').bind(key).all()).results;
    const bytes=new Uint8Array(metadata.size);let offset=0;
    for (const row of rows) { const part=asBytes(row.data); bytes.set(part,offset); offset+=part.length; }
    if (offset!==metadata.size) throw new HttpError(500,'This image could not be read.');
    return {...metadata,body:new Blob([bytes]).stream(),arrayBuffer:async()=>bytes.buffer};
  }
  async put(key, input, options) {
    const bytes=new Uint8Array(await new Response(input).arrayBuffer());
    if (!bytes.length || bytes.length>MAX) throw new HttpError(400,'Images must be below 15 MB.');
    const upload=await this.createMultipartUpload(key,options),multi=this.resumeMultipartUpload(key,upload.uploadId),parts=[];
    for (let offset=0,i=1;offset<bytes.length;offset+=PART,i++) parts.push(await multi.uploadPart(i,bytes.slice(offset,offset+PART)));
    return multi.complete(parts);
  }
  async delete(key) {
    await this.batch(['image_chunks','image_parts','image_objects'].map(table=>this.db.prepare('DELETE FROM '+table+' WHERE key=?').bind(key)));
  }
}

export const coreEnvironment = env => ({...env,CORE_ONLY:true,FILES:env.FILES||new ImageStore(env.DB)});
