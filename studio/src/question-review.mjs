import {HttpError,uid,now,hash,text,audit} from './util.mjs';
export function reviewQuestions(value){
 if(!Array.isArray(value)||!value.length||value.length>2)throw new HttpError(400,'Include one or two questions for review.');
 return value.map(q=>{const title=text(q.title,500),options=(q.options||[]).map(v=>text(v,200)).filter(Boolean);if(!title||options.length<2||options.length>12||new Set(options).size!==options.length)throw new HttpError(400,'Each question needs a title and 2–12 distinct answers.');return {title,options};});
}
export async function createQuestionReview(env,w,user,origin){
 const questions=reviewQuestions(w.data.questions),token=uid()+uid(),id=uid(),created_at=now(),expires_at=new Date(Date.now()+7*86400000).toISOString();
 const snapshot={title:w.data.title.replace(/\*/g,''),questions};
 await env.DB.prepare('INSERT INTO question_reviews(id,webinar_id,token_hash,snapshot,created_by,created_at,expires_at) VALUES(?,?,?,?,?,?,?)').bind(id,w.id,await hash(token),JSON.stringify(snapshot),user.email,created_at,expires_at).run();
 await audit(env,user.email,w.id,'question_review_created',{id});
 return {id,url:origin+'/question-review/#'+token,expires_at};
}
export async function readQuestionReview(env,token){
 if(typeof token!=='string'||token.length>100)throw new HttpError(404,'This review link isn’t available.');
 const row=await env.DB.prepare('SELECT * FROM question_reviews WHERE token_hash=? AND revoked_at IS NULL AND expires_at>?').bind(await hash(token),now()).first();
 if(!row)throw new HttpError(410,'This review link has expired or been closed. Ask for a new link.');return row;
}
export async function questionReviewAction(env,input){
 const row=await readQuestionReview(env,input.token);
 if(input.action==='respond'){
  const reviewer=text(input.reviewer,120);if(!reviewer)throw new HttpError(400,'Add your name so the team knows who reviewed the questions.');
  const response={reviewer,questions:reviewQuestions(input.questions),notes:text(input.notes,6000),at:now()};
  // One response per link prevents a forwarded link from overwriting an earlier review.
  const result=await env.DB.prepare('UPDATE question_reviews SET response=? WHERE id=? AND response IS NULL AND revoked_at IS NULL').bind(JSON.stringify(response),row.id).run();
  if(!result.meta.changes)throw new HttpError(409,'Feedback has already been saved for this link. Ask the team for a new link to make further changes.');
  return {saved:true};
 }
 return {...JSON.parse(row.snapshot),expires_at:row.expires_at,submitted:!!row.response};
}
export async function listQuestionReviews(env,id){
 const rows=await env.DB.prepare('SELECT id,snapshot,response,created_at,expires_at,revoked_at FROM question_reviews WHERE webinar_id=? ORDER BY created_at DESC').bind(id).all();
 return rows.results.map(r=>({...r,snapshot:JSON.parse(r.snapshot),response:r.response?JSON.parse(r.response):null}));
}
export async function revokeQuestionReview(env,webinarId,id){await env.DB.prepare('UPDATE question_reviews SET revoked_at=? WHERE id=? AND webinar_id=?').bind(now(),id,webinarId).run();return {revoked:true};}
