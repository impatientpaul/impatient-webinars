import {HttpError, uid, now} from './util.mjs';
import {validateData} from './domain.mjs';
import {getWebinar} from './store.mjs';

// A live copy owns its images and never inherits registration or Zoom identifiers.
export async function cloneWebinar(env, source, {live = false, actor, clearDate = false}) {
  const id = uid();
  const copy = validateData(source.data);
  if(clearDate){copy.date='';delete copy.start;}
  const replacements = new Map();
  const created = [];
  const slots = [[copy, 'hero'], [copy, 'sponsorLogo'], [copy, 'divider'], [copy.host, 'image'], ...copy.speakers.map(s => [s, 'image'])];
  try {
    for (const [object, field] of slots) {
      const value = object[field];
      const match = /^\/api\/files\/([\w-]+)$/.exec(value || '');
      if (!match) continue;
      if (!replacements.has(value)) {
        const f = await env.DB.prepare('SELECT * FROM files WHERE id=? AND webinar_id=? AND complete=1').bind(match[1], source.id).first();
        if (!f || !f.mime.startsWith('image/')) throw new HttpError(400, 'An image is missing from the source webinar. Replace it before making a copy.');
        const image = await env.FILES.get(f.key);
        if (!image) throw new HttpError(400, 'A source image could not be read.');
        const fileId = uid(), key = id + '/' + fileId + '/' + f.name;
        await env.FILES.put(key, image.body, {httpMetadata:{contentType:f.mime}});
        created.push({id:fileId, key});
        await env.DB.prepare('INSERT INTO files VALUES (?,?,?,?,?,?,?,?,1,?)').bind(fileId,id,f.name,f.mime,f.size,'image',key,null,now()).run();
        replacements.set(value, '/api/files/' + fileId);
      }
      object[field] = replacements.get(value);
    }
    await env.DB.prepare('INSERT INTO webinars(id,mode,status,data,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?)').bind(id,live?'live':'practice','draft',JSON.stringify(copy),actor,now(),now()).run();
    return getWebinar(env,id);
  } catch (error) {
    for (const f of created) {
      await env.DB.prepare('DELETE FROM files WHERE id=?').bind(f.id).run();
      await env.FILES.delete(f.key);
    }
    throw error;
  }
}
