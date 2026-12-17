// Builds worker/src/events.generated.json from every page's event-config.js.
// Run from anywhere: node worker/build-events.mjs
// Pages count if their folder is webinarNN (NN >= 84) or test-<name>. Templates are ignored.
import { readdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'worker', 'src', 'events.generated.json');

const ID = /^[A-Za-z0-9_-]{6,160}$/;
const FIELD = /^[a-z][a-z0-9_]{0,63}$/;
const RESERVED = new Set(['first_name', 'last_name', 'email', 'organization', 'job_title', 'country',
  'marketing_consent', 'registration_source', 'website', 'form_started_at', 'answers', 'event', 'tracking']);

export function pageKey(folder) {
  const numbered = /^webinar([1-9]\d*)$/.exec(folder);
  if (numbered) return Number(numbered[1]) >= 84 ? numbered[1] : null;
  return /^test-[a-z0-9][a-z0-9-]{0,40}$/.test(folder) ? folder : null;
}

export function readConfig(file) {
  const sandbox = { window: {} };
  vm.runInNewContext(readFileSync(file, 'utf8'), sandbox, { filename: file, timeout: 1000 });
  return sandbox.window.WEBINAR_CONFIG?.event;
}

export function validate(event, where) {
  const problems = [];
  const t = v => (typeof v === 'string' ? v.trim() : '');
  if (!event || typeof event !== 'object') return [`${where}: no WEBINAR_CONFIG.event`];
  if (!ID.test(t(event.id)) || /REPLACE/i.test(t(event.id))) problems.push(`${where}: Zoom event id is missing or still a placeholder`);
  if (t(event.ticket_type_id) && !ID.test(t(event.ticket_type_id))) problems.push(`${where}: ticket_type_id looks wrong`);
  const consent = t(event.consent_question);
  if (!consent || consent.length > 500 || /REPLACE/i.test(consent)) problems.push(`${where}: consent_question must be 1–500 characters`);
  const questions = Array.isArray(event.questions) ? event.questions : [];
  if (questions.length > 8) problems.push(`${where}: more than 8 questions`);
  const fields = new Set();
  questions.forEach((q, i) => {
    const field = t(q?.field);
    if (!FIELD.test(field) || RESERVED.has(field)) problems.push(`${where}: question ${i + 1} has an unusable field name`);
    if (fields.has(field)) problems.push(`${where}: field "${field}" is used twice`);
    fields.add(field);
    const title = t(q?.title);
    if (!title || title.length > 500) problems.push(`${where}: question ${i + 1} title must be 1–500 characters`);
    const options = (Array.isArray(q?.options) ? q.options : []).map(t).filter(Boolean);
    if (options.length < 2 || options.length > 12) problems.push(`${where}: question ${i + 1} needs 2–12 answers`);
    if (options.some(o => o.length > 200)) problems.push(`${where}: question ${i + 1} has an answer over 200 characters`);
    if (new Set(options).size !== options.length) problems.push(`${where}: question ${i + 1} repeats an answer`);
  });
  return problems;
}

export function normalise(event) {
  const t = v => (typeof v === 'string' ? v.trim() : '');
  return {
    id: t(event.id),
    ticket_type_id: t(event.ticket_type_id),
    registration_source: t(event.registration_source) || 'Impatient',
    consent_question: t(event.consent_question),
    questions: (event.questions || []).map(q => ({
      field: t(q.field),
      title: t(q.title),
      options: q.options.map(t).filter(Boolean),
    })),
  };
}

export function buildEvents(base = root) {
  const events = {};
  const problems = [];
  for (const folder of readdirSync(base, { withFileTypes: true })) {
    if (!folder.isDirectory()) continue;
    const key = pageKey(folder.name);
    const file = join(base, folder.name, 'event-config.js');
    if (!key || !existsSync(file)) continue;
    let event;
    try { event = readConfig(file); } catch (error) { problems.push(`${folder.name}: event-config.js won't run (${error.message})`); continue; }
    const found = validate(event, folder.name);
    if (found.length) { problems.push(...found); continue; }
    events[key] = normalise(event);
  }
  return { events, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { events, problems } = buildEvents();
  if (problems.length) {
    console.error('Registration settings need fixing before deploy:\n- ' + problems.join('\n- '));
    process.exit(1);
  }
  writeFileSync(out, JSON.stringify(events, null, 2) + '\n');
  console.log(`Wrote ${Object.keys(events).length} registration settings: ${Object.keys(events).join(', ')}`);
}
