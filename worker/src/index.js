// Impatient webinar router and registration service.
//
// Routes www.impatient.health/webinars/* :
//   webinar1–83                  -> existing WordPress origin (unchanged)
//   webinarNN (84+)              -> GitHub Pages folder webinarNN, unless a KV override exists
//   webinarNN/api/register       -> registers with Zoom using that folder's own event-config.js
//   test-<name>/                 -> GitHub Pages folder test-<name> (unlisted rehearsal pages)
//
// The Zoom event, questions and consent wording come from EVENTS, which is built from each
// folder's event-config.js at deploy time. Nothing the browser sends can choose the event.
// Zoom credentials live only in Cloudflare secrets: ZOOM_ACCOUNT_ID, ZOOM_CLIENT_ID, ZOOM_CLIENT_SECRET.
import EVENTS from './events.generated.json' with { type: 'json' };

// ---------- Registration ----------

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  },
});

const text = value => (typeof value === 'string' ? value.trim() : '');
const within = (value, max) => value.length > 0 && value.length <= max;
const validEmail = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
const MAX_BODY = 20000;

// Same cleaning and 16-character limit as the previous service, so Zoom source labels stay comparable.
export const registrationSource = value => {
  const cleaned = text(value)
    .replace(/[^a-zA-Z0-9 _.-]/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 16);
  return cleaned || 'Impatient';
};

class ZoomError extends Error {
  constructor(code, status, body) {
    super(code);
    this.status = status;
    this.body = body;
  }
}

async function zoomAccessToken(env) {
  const credentials = btoa(`${env.ZOOM_CLIENT_ID}:${env.ZOOM_CLIENT_SECRET}`);
  const query = new URLSearchParams({ grant_type: 'account_credentials', account_id: env.ZOOM_ACCOUNT_ID });
  const response = await fetch(`https://zoom.us/oauth/token?${query}`, {
    method: 'POST',
    headers: { authorization: `Basic ${credentials}` },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token) throw new ZoomError('ZOOM_AUTH', response.status, null);
  return body.access_token;
}

async function stableExternalTicketId(eventId, email) {
  const input = new TextEncoder().encode(`${eventId}:${email.toLowerCase()}`);
  const digest = await crypto.subtle.digest('SHA-256', input);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('').slice(0, 40);
}

// Both the route and the server-side Zoom ID must be approved. Reusing a
// page number or copying its config cannot enable guests on another event.
const guestEvents = new Map([
  ['97', 'QdG_zn3VRG-vIw7TKMWJqg'],
  ['96', 'SsE0mWvpRI-9aTvehewh2A'],
  ['test-rehearsal', 'hNfFcvxRRsegGv135QT3EA'],
]);

function confirmedTicket(ticket, event, email) {
  return !!text(ticket?.ticket_id) && text(ticket.email).toLowerCase() === email &&
    (!ticket.event_id || ticket.event_id === event.id) &&
    (!ticket.ticket_type_id || !event.ticket_type_id || ticket.ticket_type_id === event.ticket_type_id) &&
    (!ticket.status || ['active', 'issued', 'registered', 'valid', 'confirmed', 'approved'].includes(text(ticket.status).toLowerCase())) &&
    ticket.registration_needed !== true && !ticket.error && (!ticket.event_registration_link || !!text(ticket.event_join_link));
}

// Looks for an existing ticket for this email so a repeat sign-up doesn't trigger another
// confirmation email. Returns true, false, or null when Zoom wouldn't answer (registration then
// goes ahead, because a missed sign-up is worse than a second email).
async function hasExistingTicket(event, email, accessToken) {
  const query = new URLSearchParams({ email, page_size: '300' });
  try {
    const response = await fetch(`https://api.zoom.us/v2/zoom_events/events/${encodeURIComponent(event.id)}/tickets?${query}`, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body?.error || body?.errors?.length) {
      console.error('ticket_lookup_failed', JSON.stringify({ event_id: event.id, status: response.status, zoom: zoomErrorSummary(body) }));
      return null;
    }
    const tickets = Array.isArray(body?.tickets) ? body.tickets : [];
    return tickets.some(ticket => confirmedTicket(ticket, event, email) &&
      (!event.ticket_type_id || ticket.ticket_type_id === event.ticket_type_id));
  } catch {
    console.error('ticket_lookup_failed', JSON.stringify({ event_id: event.id, status: null }));
    return null;
  }
}

// Only trust this version's verified event/email claims. The previous worker
// could mark an empty response or an unrelated conflict as registered.
// Remembers completed sign-ups by a pseudonymous key so a repeat
// sign-up doesn't reach Zoom again and trigger another confirmation email. Works even when the Zoom
// app isn't allowed to list tickets. Failures here never block a registration.
const REMEMBER_SECONDS = 60 * 60 * 24; // 24 hours: catches repeat clicks without blocking a later re-registration
async function rememberedKey(env, key, event) {
  try { return env.WEBINAR_ROUTES ? (await env.WEBINAR_ROUTES.get(`registered:${key}`)) === `verified-ticket-v1:${event.ticket_type_id || ''}` : false; } catch { return false; }
}
async function remember(env, key, event) {
  try { if (env.WEBINAR_ROUTES) await env.WEBINAR_ROUTES.put(`registered:${key}`, `verified-ticket-v1:${event.ticket_type_id || ''}`, { expirationTtl: REMEMBER_SECONDS }); } catch { /* ignore */ }
}

async function createZoomTicket(data, event, source, env, page) {
  const ticketKey = await stableExternalTicketId(event.id, data.email);
  if (await rememberedKey(env, ticketKey, event)) return 'already_registered';
  const accessToken = await zoomAccessToken(env);
  if (await hasExistingTicket(event, data.email, accessToken) === true) {
    await remember(env, ticketKey, event);
    return 'already_registered';
  }
  const ticket = {
    email: data.email,
    first_name: data.first_name,
    last_name: data.last_name,
    country: data.country,
    job_title: data.job_title,
    organization: data.organization,
    send_notification: true,
    external_ticket_id: ticketKey,
    custom_questions: [
      ...event.questions.map(question => ({ title: question.title, answer: data.answers[question.field] })),
      { title: event.consent_question, answer: 'Yes' },
    ],
  };
  if (guestEvents.has(page) && guestEvents.get(page) === event.id) {
    ticket.fast_join = true;
    ticket.registration_needed = false;
  }
  if (event.ticket_type_id) ticket.ticket_type_id = event.ticket_type_id;

  const response = await fetch(`https://api.zoom.us/v2/zoom_events/events/${encodeURIComponent(event.id)}/tickets?validation_level=standard`, {
    method: 'POST',
    headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({ registration_source: source, tickets: [ticket] }),
  });
  const body = await response.json().catch(() => ({}));
  const errors = Array.isArray(body?.errors) ? body.errors : [];
  const returned = Array.isArray(body?.tickets) ? body.tickets : [];
  if (response.ok && !body?.error && (body?.errors == null || (Array.isArray(body.errors) && errors.length === 0)) &&
      returned.length === 1 && confirmedTicket(returned[0], event, data.email) &&
      (!returned[0].external_ticket_id || returned[0].external_ticket_id === ticketKey)) {
    await remember(env, ticketKey, event);
    return 'created';
  }
  // A 409 or wording such as "duplicate custom questions" proves nothing.
  // Reconcile a possible repeat with the same event and email. Never repost.
  if (response.status === 409 || /already registered|duplicate|already exists/i.test(JSON.stringify(body)) ||
      (response.ok && errors.length === 0)) {
    if (await hasExistingTicket(event, data.email, accessToken) === true) {
      await remember(env, ticketKey, event);
      return 'already_registered';
    }
    throw new ZoomError('ZOOM_UNCONFIRMED', response.status, body);
  }
  if (response.status === 429) throw new ZoomError('ZOOM_BUSY', response.status, body);
  if (response.status < 500 || errors.length > 0) throw new ZoomError('ZOOM_REJECTED', response.status, body);
  throw new ZoomError('ZOOM_UNAVAILABLE', response.status, body);
}

// Keep logs useful without storing names or emails: Zoom's codes only, never its full message.
function zoomErrorSummary(body) {
  if (!body || typeof body !== 'object') return null;
  const errors = Array.isArray(body?.errors) ? body.errors : [];
  return { code: body.code ?? null, error_codes: errors.map(e => e?.code ?? e?.error_code ?? null).slice(0, 10) };
}

export async function handleRegistration(request, env, pageKeyValue, events = EVENTS) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { allow: 'POST, OPTIONS' } });
  if (request.method !== 'POST') return json({ message: 'Method not allowed.' }, 405);
  if (!request.headers.get('content-type')?.toLowerCase().includes('application/json')) {
    return json({ message: 'Please use the registration form on this page.' }, 415);
  }
  const event = events[pageKeyValue];
  if (!event) return json({ message: 'Registration is not open for this page.' }, 404);
  if (env.ONLY_TEST_PAGES === '1' && !pageKeyValue.startsWith('test-')) {
    return json({ message: 'Registration is not open for this page.' }, 404);
  }
  if (!env.ZOOM_ACCOUNT_ID || !env.ZOOM_CLIENT_ID || !env.ZOOM_CLIENT_SECRET) {
    return json({ message: 'Registration is not connected yet. Please check back shortly.' }, 503);
  }

  const bodyText = await request.text();
  if (!bodyText || bodyText.length > MAX_BODY) return json({ message: 'Please check the form and try again.' }, 400);
  let raw;
  try { raw = JSON.parse(bodyText); } catch { raw = null; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return json({ message: 'Please check the form and try again.' }, 400);
  if (text(raw.website)) return json({ ok: true });

  const startedAt = Number(raw.form_started_at);
  if (!Number.isFinite(startedAt) || Date.now() - startedAt < 800) {
    return json({ message: 'Please reopen the form and try again.' }, 400);
  }

  const data = {
    first_name: text(raw.first_name),
    last_name: text(raw.last_name),
    email: text(raw.email).toLowerCase(),
    organization: text(raw.organization),
    job_title: text(raw.job_title),
    country: text(raw.country).toUpperCase(),
    marketing_consent: text(raw.marketing_consent),
    answers: {},
  };
  if (!within(data.first_name, 80) || !within(data.last_name, 80) || !validEmail(data.email) ||
      !within(data.organization, 120) || !within(data.job_title, 120) || !/^[A-Z]{2}$/.test(data.country) ||
      data.marketing_consent !== 'Yes') {
    return json({ message: 'Please complete every field with valid details.' }, 400);
  }
  const answers = raw.answers && typeof raw.answers === 'object' ? raw.answers : {};
  for (const question of event.questions) {
    // Standard pages send answers inside "answers"; the webinar95 debate page sends them at the top level.
    const answer = text(answers[question.field] ?? raw[question.field]);
    if (!question.options.includes(answer)) return json({ message: 'Please answer every registration question.' }, 400);
    data.answers[question.field] = answer;
  }
  // Only the tracking label comes from the visitor; everything else comes from the page's settings.
  const source = registrationSource(text(raw.registration_source) || text(raw.event?.registration_source) || event.registration_source);

  try {
    const outcome = await createZoomTicket(data, event, source, env, pageKeyValue);
    console.log('registration_ok', JSON.stringify({ page: pageKeyValue, event_id: event.id, outcome, source }));
    return json({ ok: true, ticket_confirmed: true });
  } catch (error) {
    console.error('registration_failed', JSON.stringify({
      page: pageKeyValue, event_id: event.id, code: error.message, status: error.status ?? null, zoom: zoomErrorSummary(error.body),
    }));
    if (error.message === 'ZOOM_UNCONFIRMED') {
      return json({ message: 'We could not confirm your ticket. Please check your email for a joining link before trying again.' }, 503);
    }
    if (error.message === 'ZOOM_REJECTED') {
      return json({ message: 'Zoom could not accept these details. Please check them and try again.' }, 422);
    }
    return json({ message: 'Registration is temporarily unavailable. Please try again in a few minutes.' }, 503);
  }
}

// ---------- Routing (kept from the deployed v5 router unless marked NEW) ----------

function validRoute(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    const prefix = url.pathname.replace(/\/+$/, '');
    return { origin: url.origin, prefix };
  } catch {
    return null;
  }
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function rewriteText(body, origin, prefix, publicBase, basePath) {
  if (prefix) {
    body = body
      .split(origin + prefix).join(publicBase)
      .split(origin).join(publicBase)
      .replace(new RegExp(`(["'\`(])${escapeRegExp(prefix)}(?=[/"'\`)?#])`, 'g'), `$1${basePath}`);
  }
  return body
    .split(origin).join(publicBase)
    .replace(/(["'`(])\/(api|assets)\//g, `$1${basePath}/$2/`)
    .replace(/(["'`(])\/(style\.css|script\.js)/g, `$1${basePath}/$2`);
}

function rewriteHeaderValue(value, origin, prefix, publicBase) {
  if (prefix) value = value.split(origin + prefix).join(publicBase);
  return value.split(origin).join(publicBase);
}

const GITHUB_ORIGIN = 'https://impatientpaul.github.io';
const GITHUB_BASE = '/impatient-webinars';

// Explicit KV overrides (currently webinar95), unchanged from the deployed router.
async function proxyOverride(request, incoming, match, webinarNumber, route) {
  const { origin, prefix } = route;
  if (prefix && !match[2]) {
    const target = new URL(`/webinars/webinar${webinarNumber}/` + incoming.search, incoming.origin);
    return Response.redirect(target.toString(), 301);
  }
  const basePath = `/webinars/webinar${webinarNumber}`;
  const publicBase = `${incoming.origin}${basePath}`;
  const remainingPath = match[2] || '/';
  const upstreamUrl = new URL(prefix + remainingPath + incoming.search, origin);
  const upstream = await fetch(new Request(upstreamUrl.toString(), request));
  const headers = new Headers(upstream.headers);
  headers.delete('set-cookie');
  const contentType = headers.get('content-type') || '';
  const location = headers.get('location');
  if (prefix && location?.startsWith(origin + prefix)) {
    headers.set('location', location.replace(origin + prefix, publicBase));
  } else if (location?.startsWith(origin)) {
    headers.set('location', location.replace(origin, publicBase));
  } else if (prefix && (location === prefix || location?.startsWith(prefix + '/') || location?.startsWith(prefix + '?'))) {
    headers.set('location', basePath + location.slice(prefix.length));
  } else if (location?.startsWith('/')) {
    headers.set('location', basePath + location);
  }
  for (const headerName of ['content-security-policy', 'content-security-policy-report-only', 'link']) {
    const value = headers.get(headerName);
    if (value) headers.set(headerName, rewriteHeaderValue(value, origin, prefix, publicBase));
  }
  if (headers.get('access-control-allow-origin') === origin) headers.set('access-control-allow-origin', incoming.origin);
  const requiresRewriting = contentType.includes('text/html') || contentType.includes('text/css') || contentType.includes('javascript');
  if (!requiresRewriting) return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers });
  let body = await upstream.text();
  body = rewriteText(body, origin, prefix, publicBase, basePath);
  headers.delete('content-length');
  headers.delete('content-encoding');
  headers.delete('etag');
  return new Response(body, { status: upstream.status, statusText: upstream.statusText, headers });
}

function githubRewrite(value, publicRoot) {
  return value
    .split(GITHUB_ORIGIN + GITHUB_BASE).join(publicRoot)
    .split('//impatientpaul.github.io' + GITHUB_BASE).join(publicRoot.replace(/^https:/, ''))
    .replace(/(["'`(=\s])\/impatient-webinars(?=[/"'`)?#\s]|$)/g, '$1/webinars');
}

// Serve /webinars/<rest> from https://impatientpaul.github.io/impatient-webinars/<rest>.
async function proxyGitHub(request, incoming, rest) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
  }
  const publicRoot = `${incoming.origin}/webinars`;
  const upstreamUrl = GITHUB_ORIGIN + GITHUB_BASE + rest + incoming.search;
  const forward = new Headers();
  for (const name of ['accept', 'accept-language', 'user-agent', 'if-none-match', 'if-modified-since', 'range']) {
    const value = request.headers.get(name);
    if (value) forward.set(name, value);
  }
  const upstream = await fetch(upstreamUrl, { method: request.method, headers: forward, redirect: 'manual' });
  const headers = new Headers(upstream.headers);
  headers.delete('set-cookie');
  const location = headers.get('location');
  if (location) {
    const abs = new URL(location, upstreamUrl);
    if (abs.host === 'impatientpaul.github.io' && (abs.pathname === GITHUB_BASE || abs.pathname.startsWith(GITHUB_BASE + '/'))) {
      const search = abs.search || incoming.search;
      headers.set('location', publicRoot + abs.pathname.slice(GITHUB_BASE.length) + search + abs.hash);
    }
  }
  const contentType = headers.get('content-type') || '';
  const textual = contentType.includes('text/html') || contentType.includes('text/css') || contentType.includes('javascript');
  if (!textual || request.method === 'HEAD' || upstream.status === 304) {
    return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers });
  }
  const original = await upstream.text();
  const body = githubRewrite(original, publicRoot);
  if (body !== original) {
    headers.delete('content-length');
    headers.delete('etag');
  }
  headers.delete('content-encoding');
  return new Response(body, { status: upstream.status, statusText: upstream.statusText, headers });
}

export default {
  async fetch(request, env) {
    const incoming = new URL(request.url);
    const path = incoming.pathname;

    if (path === '/webinars/style.css' || path === '/webinars/script.js' || path.startsWith('/webinars/assets/')) {
      return proxyGitHub(request, incoming, path.slice('/webinars'.length));
    }

    // NEW: unlisted rehearsal pages at /webinars/test-<name>/, outside the public number sequence.
    // NEW: which router version is live (used to confirm deploys and rollbacks).
    if (path === '/webinars/router-version') {
      return json({ version: env.ROUTER_VERSION || 'unknown' });
    }

    const test = path.match(/^\/webinars\/(test-[a-z0-9][a-z0-9-]{0,40})(\/.*)?$/);
    if (test) {
      if (test[2] === '/api/register') return handleRegistration(request, env, test[1]);
      if (!test[2]) return Response.redirect(`${incoming.origin}/webinars/${test[1]}/${incoming.search}`, 301);
      return proxyGitHub(request, incoming, `/${test[1]}${test[2]}`);
    }

    const match = path.match(/^\/webinars\/webinar(\d+)(\/.*)?$/);
    if (!match) return fetch(request);
    const webinarNumber = Number(match[1]);

    // Permanently protect the historical WordPress archive.
    if (
      request.method === 'GET' &&
      webinarNumber >= 1 && webinarNumber <= 83 &&
      String(webinarNumber) === match[1] &&
      (!match[2] || match[2] === '/' || match[2] === '/index.html')
    ) {
      const response = await fetch(request);
      if (response.status !== 200 || !/^text\/html(?:;|$)/i.test(response.headers.get('content-type') || '')) return response;
      return new HTMLRewriter()
        .on('meta[name="color-scheme"]', { element(meta) { meta.remove(); } })
        .on('head', {
          element(head) {
            head.prepend('<meta name="color-scheme" content="only light"><style>:root { color-scheme: only light; }</style>', { html: true });
          },
        })
        .transform(response);
    }
    if (webinarNumber <= 83 || String(webinarNumber) !== match[1]) return fetch(request);

    // Explicit KV overrides always win (webinar95 until its cutover).
    const route = env.WEBINAR_ROUTES ? validRoute(await env.WEBINAR_ROUTES.get(String(webinarNumber))) : null;
    if (route) return proxyOverride(request, incoming, match, webinarNumber, route);

    // CHANGED: registrations are handled here instead of being forwarded to the ChatGPT-hosted service.
    if (match[2] === '/api/register') return handleRegistration(request, env, String(webinarNumber));

    if (!match[2]) return Response.redirect(`${incoming.origin}/webinars/webinar${webinarNumber}/${incoming.search}`, 301);
    return proxyGitHub(request, incoming, `/webinar${webinarNumber}${match[2]}`);
  },
};
