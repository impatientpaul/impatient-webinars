// Offline checks. Every Zoom call is mocked; nothing real is created.
// Run: node worker/build-events.mjs && node --test worker/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEvents, validate, pageKey } from '../build-events.mjs';
import worker, { handleRegistration, registrationSource } from '../src/index.js';

const env = { ZOOM_ACCOUNT_ID: 'acct', ZOOM_CLIENT_ID: 'id', ZOOM_CLIENT_SECRET: 'secret' };
const EVENT = {
  id: 'TESTevent123', ticket_type_id: '', registration_source: 'Impatient website',
  consent_question: 'Consent title',
  questions: [
    { field: 'question_one', title: 'Q1', options: ['A', 'B'] },
    { field: 'question_two', title: 'Q2', options: ['C', 'D'] },
  ],
};
const EVENTS = { '97': EVENT, 'test-rehearsal': { ...EVENT, id: 'TESTrehearsal1' } };

function form(extra = {}) {
  return {
    first_name: 'Test', last_name: 'Person', email: 'Paul@Example.com', organization: 'Impatient',
    job_title: 'Tester', country: 'gb', marketing_consent: 'Yes', website: '',
    form_started_at: String(Date.now() - 5000),
    answers: { question_one: 'A', question_two: 'D' },
    event: { id: 'ATTACKER_EVENT', consent_question: 'x', questions: [], registration_source: 'partnerX' },
    ...extra,
  };
}
const post = (body, type = 'application/json') => new Request('https://www.impatient.health/webinars/webinar97/api/register', {
  method: 'POST', headers: { 'content-type': type }, body: typeof body === 'string' ? body : JSON.stringify(body),
});

function mockZoom(ticketResponse = undefined, lookup = { status: 200, body: { tickets: [] } }) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith('https://zoom.us/oauth/token')) return Response.json({ access_token: 'tok' });
    const res = (init.method || 'GET') === 'GET' ? lookup : ticketResponse ??
      { status: 201, body: { tickets: [{ ticket_id: 't1', email: JSON.parse(init.body).tickets[0].email }] } };
    return new Response(JSON.stringify(res.body), { status: res.status, headers: { 'content-type': 'application/json' } });
  };
  return calls;
}
const creates = calls => calls.filter(c => c.init.method === 'POST' && c.url.includes('/tickets'));

test('registers with the page\'s own event, ignoring the event the browser sends', async () => {
  const calls = mockZoom();
  const res = await handleRegistration(post(form()), env, '97', EVENTS);
  assert.equal(res.status, 200);
  const lookup = calls.find(c => c.url.includes('/tickets?email='));
  assert.match(lookup.url, /email=paul%40example\.com/);
  const zoom = creates(calls)[0];
  assert.match(zoom.url, /\/events\/TESTevent123\/tickets\?validation_level=standard$/);
  const sent = JSON.parse(zoom.init.body);
  assert.equal(sent.registration_source, 'partnerX');
  const t = sent.tickets[0];
  assert.equal(t.email, 'paul@example.com');
  assert.equal(t.country, 'GB');
  assert.equal(t.send_notification, true);
  assert.equal(t.external_ticket_id.length, 40);
  assert.deepEqual(t.custom_questions, [
    { title: 'Q1', answer: 'A' }, { title: 'Q2', answer: 'D' }, { title: 'Consent title', answer: 'Yes' },
  ]);
  assert.ok(!('ticket_type_id' in t));
});

test('debate-style pages can send answers at the top level', async () => {
  const calls = mockZoom();
  const body = form({ answers: undefined, event: undefined, question_one: 'B', question_two: 'C', registration_source: 'linkedin' });
  const res = await handleRegistration(post(body), env, '97', EVENTS);
  assert.equal(res.status, 200);
  const sent = JSON.parse(creates(calls)[0].init.body);
  assert.equal(sent.registration_source, 'linkedin');
  assert.deepEqual(sent.tickets[0].custom_questions.slice(0, 2), [{ title: 'Q1', answer: 'B' }, { title: 'Q2', answer: 'C' }]);
});

test('pages without settings cannot register anyone', async () => {
  const calls = mockZoom();
  const res = await handleRegistration(post(form()), env, '96', EVENTS);
  assert.equal(res.status, 404);
  assert.equal(calls.length, 0);
});

test('staging only accepts test pages', async () => {
  mockZoom();
  const staging = { ...env, ONLY_TEST_PAGES: '1' };
  assert.equal((await handleRegistration(post(form()), staging, '97', EVENTS)).status, 404);
  assert.equal((await handleRegistration(post(form()), staging, 'test-rehearsal', EVENTS)).status, 200);
});

test('rejects bad input before calling Zoom', async () => {
  const calls = mockZoom();
  const cases = [
    [form({ marketing_consent: '' }), 400],
    [form({ answers: { question_one: 'Z', question_two: 'D' } }), 400],
    [form({ email: 'nope' }), 400],
    [form({ country: 'GBR' }), 400],
    [form({ form_started_at: String(Date.now()) }), 400],
    ['[1,2]', 400],
    ['x'.repeat(20001), 400],
  ];
  for (const [body, status] of cases) assert.equal((await handleRegistration(post(body), env, '97', EVENTS)).status, status);
  assert.equal((await handleRegistration(post(form(), 'text/plain'), env, '97', EVENTS)).status, 415);
  assert.equal(calls.length, 0);
});

test('honeypot returns success without registering', async () => {
  const calls = mockZoom();
  const res = await handleRegistration(post(form({ website: 'spam' })), env, '97', EVENTS);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(calls.length, 0);
});

test('missing Zoom secrets give a clear 503', async () => {
  mockZoom();
  assert.equal((await handleRegistration(post(form()), {}, '97', EVENTS)).status, 503);
});

test('Zoom outcomes map to the same messages as before', async () => {
  mockZoom({ status: 409, body: { message: 'already registered' } });
  assert.equal((await handleRegistration(post(form()), env, '97', EVENTS)).status, 503);
  mockZoom({ status: 400, body: { code: 300, message: 'bad' } });
  assert.equal((await handleRegistration(post(form()), env, '97', EVENTS)).status, 422);
  mockZoom({ status: 200, body: { errors: [{ code: 1 }] } });
  assert.equal((await handleRegistration(post(form()), env, '97', EVENTS)).status, 422);
  mockZoom({ status: 502, body: {} });
  assert.equal((await handleRegistration(post(form()), env, '97', EVENTS)).status, 503);
  mockZoom({ status: 429, body: {} });
  assert.equal((await handleRegistration(post(form()), env, '97', EVENTS)).status, 503);
});

test('only POST registers', async () => {
  mockZoom();
  const get = new Request('https://www.impatient.health/webinars/webinar97/api/register');
  assert.equal((await handleRegistration(get, env, '97', EVENTS)).status, 405);
});

test('source label rule is unchanged (16 characters)', () => {
  assert.equal(registrationSource('Within3_Business_Development'), 'Within3_Business');
  assert.equal(registrationSource('  <script>  '), 'script');
  assert.equal(registrationSource(''), 'Impatient');
});

test('router: old pages untouched, new pages and test pages from GitHub, no-slash redirect keeps query', async () => {
  const seen = [];
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    seen.push(url);
    return new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/plain' } });
  };
  const kv = { get: async key => (key === '95' ? 'https://pharma-profits-debate.paul-simms.chatgpt.site' : null) };
  const e = { ...env, WEBINAR_ROUTES: kv };
  await worker.fetch(new Request('https://www.impatient.health/webinars/webinar97/?partner=x'), e);
  assert.equal(seen.at(-1), 'https://impatientpaul.github.io/impatient-webinars/webinar97/?partner=x');
  await worker.fetch(new Request('https://www.impatient.health/webinars/test-rehearsal/'), e);
  assert.equal(seen.at(-1), 'https://impatientpaul.github.io/impatient-webinars/test-rehearsal/');
  await worker.fetch(new Request('https://www.impatient.health/webinars/webinar95/'), e);
  assert.equal(seen.at(-1), 'https://pharma-profits-debate.paul-simms.chatgpt.site/');
  await worker.fetch(new Request('https://www.impatient.health/webinars/webinar83/style.css'), e);
  assert.equal(seen.at(-1), 'https://www.impatient.health/webinars/webinar83/style.css');
  const redirect = await worker.fetch(new Request('https://www.impatient.health/webinars/webinar97?utm_source=li'), e);
  assert.equal(redirect.status, 301);
  assert.equal(redirect.headers.get('location'), 'https://www.impatient.health/webinars/webinar97/?utm_source=li');
});

test('every real page in the repository has valid registration settings', () => {
  const { events, problems } = buildEvents();
  assert.deepEqual(problems, []);
  for (const key of ['95', '96', '97']) assert.ok(events[key], `missing settings for webinar${key}`);
});

test('settings checks catch placeholders and clashes', () => {
  assert.ok(validate({ id: 'REPLACE_WITH_ZOOM_EVENT_ID', consent_question: 'c', questions: [] }, 'x').length > 0);
  assert.equal(pageKey('templates'), null);
  assert.equal(pageKey('webinar83'), null);
  assert.equal(pageKey('webinar98'), '98');
  assert.equal(pageKey('test-rehearsal'), 'test-rehearsal');
  assert.ok(validate({ id: 'abcdefg', consent_question: 'c', questions: [{ field: 'email', title: 't', options: ['a', 'b'] }] }, 'x').length > 0);
  assert.ok(validate({ id: 'abcdefg', consent_question: 'c', questions: [{ field: 'q', title: 't', options: ['a', 'a'] }] }, 'x').length > 0);
});

test('a repeat sign-up finds the existing ticket and sends nothing to Zoom', async () => {
  const calls = mockZoom(undefined, { status: 200, body: { tickets: [{ ticket_id: 't1', email: 'paul@example.com' }] } });
  const res = await handleRegistration(post(form()), env, '97', EVENTS);
  assert.deepEqual(await res.json(), { ok: true, ticket_confirmed: true });
  assert.equal(creates(calls).length, 0);
});

test('someone else\'s ticket does not block a new sign-up', async () => {
  const calls = mockZoom(undefined, { status: 200, body: { tickets: [{ email: 'other@example.com' }] } });
  assert.equal((await handleRegistration(post(form()), env, '97', EVENTS)).status, 200);
  assert.equal(creates(calls).length, 1);
});

test('if Zoom won\'t answer the lookup, the sign-up still goes ahead', async () => {
  const calls = mockZoom(undefined, { status: 401, body: { code: 104 } });
  assert.equal((await handleRegistration(post(form()), env, '97', EVENTS)).status, 200);
  assert.equal(creates(calls).length, 1);
});

test('router-version reports the deployed commit', async () => {
  const res = await worker.fetch(new Request('https://www.impatient.health/webinars/router-version'), { ROUTER_VERSION: 'abc1234' });
  assert.deepEqual(await res.json(), { version: 'abc1234' });
});

test('without Zoom lookup permission, a repeat sign-up is still caught by the router\'s memory', async () => {
  const store = new Map();
  const kv = { get: async k => (store.has(k) ? store.get(k) : null), put: async (k, v) => { store.set(k, v); } };
  const e = { ...env, WEBINAR_ROUTES: kv };
  const calls = mockZoom(undefined, { status: 401, body: { code: 104 } });
  assert.equal((await handleRegistration(post(form()), e, '97', EVENTS)).status, 200);
  assert.equal((await handleRegistration(post(form()), e, '97', EVENTS)).status, 200);
  assert.equal((await handleRegistration(post(form({ email: 'PAUL@example.com ' })), e, '97', EVENTS)).status, 200);
  assert.equal(creates(calls).length, 1);
  assert.ok([...store.keys()].every(k => /^registered:[0-9a-f]{40}$/.test(k)), 'stores only a hash');
  assert.equal((await handleRegistration(post(form({ email: 'new@example.com' })), e, '97', EVENTS)).status, 200);
  assert.equal(creates(calls).length, 2);
});

test('real build output requests a guest ticket on only the exact approved page/event pair', async () => {
  const { events } = buildEvents();
  for (const key of ['96', '97', 'test-rehearsal', '95', 'test-other', '98']) {
    const event = events[key] || events['97'];
    const calls = mockZoom();
    const answers = Object.fromEntries(event.questions.map(q => [q.field, q.options[0]]));
    const settings = key === 'test-rehearsal' ? { ...env, ONLY_TEST_PAGES: '1' } : env;
    const res = await handleRegistration(post(form({ answers, fast_join: true, registration_needed: false })), settings, key, { [key]: event });
    assert.deepEqual(await res.json(), { ok: true, ticket_confirmed: true });
    const ticket = JSON.parse(creates(calls)[0].init.body).tickets[0];
    assert.equal(ticket.send_notification, true);
    const guest = ['96', '97', 'test-rehearsal'].includes(key);
    assert.equal(ticket.fast_join, guest ? true : undefined);
    assert.equal(ticket.registration_needed, guest ? false : undefined);
  }
  const calls = mockZoom();
  await handleRegistration(post(form({ event: events['97'], fast_join: true })), env, '97', EVENTS);
  assert.equal(JSON.parse(creates(calls)[0].init.body).tickets[0].fast_join, undefined);
});

test('an empty response, rejected ticket or unproved duplicate cannot be confirmed or cached', async () => {
  const matching = { ticket_id: 'ticket', email: 'paul@example.com' };
  for (const body of [null, {}, { tickets: [] }, { tickets: [{ ticket_id: 'ticket' }] },
    { tickets: [{ email: matching.email }] }, { tickets: [{ ...matching, email: 'other@example.com' }] },
    { tickets: [{ ...matching, status: 'cancelled' }] }, { tickets: [{ ...matching, event_registration_link: 'https://events.zoom.us/etr/test' }] },
    { tickets: [{ ...matching, external_ticket_id: 'not-requested' }] }, { tickets: [matching, matching] },
    { errors: [{ message: 'duplicate custom questions' }] }, { message: 'already registered' }]) {
    const store = new Map();
    const settings = { ...env, WEBINAR_ROUTES: { get: async () => '1', put: async (k, v) => store.set(k, v) } };
    const calls = mockZoom({ status: body?.message ? 409 : 201, body });
    const res = await handleRegistration(post(form()), settings, '97', EVENTS);
    assert.equal(res.ok, false);
    assert.equal((await res.json()).ticket_confirmed, undefined);
    assert.equal(store.size, 0);
    assert.equal(creates(calls).length, 1);
  }
});

test('an authentic duplicate after an ambiguous POST is reconciled once, without leaking the join URL', async () => {
  let lookups = 0, creates = 0;
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).includes('/oauth/token')) return Response.json({ access_token: 'tok' });
    if (init.method === 'POST') {
      creates++;
      return Response.json({ message: 'duplicate' }, { status: 409 });
    }
    lookups++;
    return Response.json({ tickets: lookups === 1 ? [] : [{ ticket_id: 'verified', email: 'Paul@Example.com', event_join_link: 'https://events.zoom.us/ejl/private' }] });
  };
  const result = await handleRegistration(post(form()), env, '97', EVENTS);
  assert.deepEqual(await result.json(), { ok: true, ticket_confirmed: true });
  assert.equal(lookups, 2);
  assert.equal(creates, 1);
});

test('cancelled tickets, incomplete results and other ticket types are not existing registrations', async () => {
  for (const ticket of [{ ticket_id: 'other', ticket_type_id: 'another' }, { ticket_id: 'cancelled', status: 'cancelled' }, { ticket_id: '' }]) {
    const calls = mockZoom(undefined, { status: 200, body: { tickets: [{ email: 'paul@example.com', ticket_type_id: 'approved', ...ticket }] } });
    const result = await handleRegistration(post(form()), env, '97', { 97: { ...EVENT, ticket_type_id: 'approved' } });
    assert.equal(creates(calls).length, 1);
    assert.deepEqual(await result.json(), { ok: true, ticket_confirmed: true });
  }
});
