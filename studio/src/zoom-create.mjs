import {HttpError,hash,now} from './util.mjs';

// Claim the creation before sending it. A lost response must never create a second event.
export async function createEventOnce(env, webinarId, request, create) {
  const fingerprint=await hash(JSON.stringify(request)),at=now();
  const claimed=await env.DB.prepare('INSERT OR IGNORE INTO zoom_creation VALUES (?,?,?,?,?,?)').bind(webinarId,fingerprint,'creating',null,at,at).run();
  if (!claimed.meta.changes) {
    const existing=await env.DB.prepare('SELECT * FROM zoom_creation WHERE webinar_id=?').bind(webinarId).first();
    if(existing.request_hash!==fingerprint&&existing.status!=='rejected')throw new HttpError(409,'Zoom setup has already started with different event details. Keep this draft unchanged until the existing event has been checked.');
    if(existing.event_id)return existing.event_id;
    if(existing.status!=='rejected')throw new HttpError(409,'Zoom event creation is still being checked. Studio won’t create a second event. Ask the administrator to check the Zoom hub.');
    const retry=await env.DB.prepare('UPDATE zoom_creation SET status=?,request_hash=?,updated_at=? WHERE webinar_id=? AND status=?').bind('creating',fingerprint,now(),webinarId,'rejected').run();
    if(!retry.meta.changes)throw new HttpError(409,'Zoom setup is already running.');
  }
  try {
    const result=await create(request);
    if(!result.event_id)throw new HttpError(502,'Zoom did not return the event ID. Check the hub before trying again.');
    await env.DB.prepare('UPDATE zoom_creation SET status=?,event_id=?,updated_at=? WHERE webinar_id=?').bind('created',result.event_id,now(),webinarId).run();
    return result.event_id;
  } catch(error) {
    const rejected=error.upstreamStatus>=400&&error.upstreamStatus<500;
    await env.DB.prepare('UPDATE zoom_creation SET status=?,updated_at=? WHERE webinar_id=? AND event_id IS NULL').bind(rejected?'rejected':'uncertain',now(),webinarId).run();
    throw error;
  }
}
