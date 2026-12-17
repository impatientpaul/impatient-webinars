# Impatient Webinar Studio

Private internal application for creating webinars with centrally managed connections. The public webinar pages remain static folders in `impatientpaul/impatient-webinars` and keep the historic `/webinars/webinarNN/` sequence. This application is separate from the existing Cloudflare router and all existing registration services.

## Current status

The application builds. Its 24 automated tests pass, including time-zone conversion, template rendering, complete static asset bundles, image-copy isolation, protection against publishing-number collisions, encryption, validation, duplicate registrations and recovery from a lost Zoom response. A synthetic FFmpeg video test checks trimming, a removed section, intro/outro and audio. The editor and panel layout have been checked in a browser using a synthetic local account, including the mobile preview and registration form.

**It is not yet deployed or verified against live Zoom, Google, GitHub publishing, OpenAI, YouTube or Cloudflare Containers. Do not give it to the team until the acceptance checks below pass.** A local preview is not proof that the connected workflow works.

Cloudflare deployment access was connected on 17 December 2026. The separate `impatient-webinar-studio` D1 database exists and migration `0001.sql` has been applied. No existing router or webinar was changed. Deployment is waiting for approval to enable Workers Paid (required for Containers) and activate R2. Neither paid service has been enabled. Service connections and the initial Studio administrator are still to be configured.

## What the colleague does

1. Sign in to Studio and start a practice webinar.
2. Paste the approved copy or link its Google Doc. Choose a future date and add the speakers.
3. Choose Panel, Fireside or Oxford debate. Open the real example, choose the images and check the laptop/mobile preview.
4. Review the two registration questions and the consent wording. Let Studio create and configure the separate Zoom event.
5. Register, verify the ticket and its answers in Zoom, then confirm the joining email arrived.
6. When ready, create a live version. Test its separate registration before publishing. Studio assigns a number at this point and creates partner tracking links.
7. Use Preparation, Polls, Recording and Report for the rest of production. External approval, speaker relationships and the live production remain human tasks.

Practice pages use `/practice/<uuid>/`. They never allocate a webinar number or reuse the old event's audience. Copying a practice page to live creates a new draft with no Zoom ID, no ticket ID and no carried-over test result.

## Deployment

This section is for the one-off administrator setup, not the colleague's daily workflow.

Requirements: Node 24, npm, an authenticated Cloudflare deployment connection, Workers/Workflows, D1, R2 and Containers. Container image builds need Docker or a prebuilt image in a Cloudflare-accessible registry. No Docker daemon was available in the development environment; the container configuration has not been deployment-tested.

```sh
cd studio
npm ci
npm run build
npm test
npx wrangler d1 create impatient-webinar-studio
npx wrangler r2 bucket create impatient-webinar-studio-files
```

The D1 creation step is already complete in Paul's account; don't create another database there. For a new account, create the resources and replace the database ID below as usual.

Put the returned D1 database ID into `wrangler.jsonc`. The ID is a deployment identifier, not a secret. Apply the database migration and set these two Worker secrets through Cloudflare's secure entry mechanism:

| Variable | Purpose |
| --- | --- |
| `SETTINGS_KEY` | Random encryption key, at least 32 random bytes. Encrypts stored service connections and registrant details. Back it up securely; losing it makes stored data unreadable. |
| `BOOTSTRAP_TOKEN` | Random initial setup code. Allows creation of the first administrator only; remove it after setup. |

```sh
npm run db:migrate
npm run deploy
```

Create the administrator through the app's initial setup screen. Connect the services in Settings. Do not store their values in source, GitHub, a client-side script or deployment logs. Configure a separate Studio hostname only after the application has passed its checks; no change is required to the existing webinar router for the app's own interface.

`node scripts/check-deploy.mjs` performs a dry run of the Worker/asset/Workflow build without the container. It deliberately does not prove that the media container can deploy.

## Central connections

These values are encrypted in D1 by `SETTINGS_KEY`; the UI returns presence flags only.

| Stored setting | Purpose |
| --- | --- |
| `zoomAccount`, `zoomClient`, `zoomSecret` | Zoom Server-to-Server OAuth account, app ID and app secret. |
| `zoomHub` | Approved existing hub for newly created Zoom Events. |
| `githubToken` | Fine-grained token for `impatientpaul/impatient-webinars`, repository contents read/write. Use a dedicated installation or service identity for production rather than a person's broad token. |
| `openaiKey` | OpenAI API project credential; separate from ChatGPT subscriptions. |
| `openaiModel` | Responses API model available to the project. |
| `googleClient`, `googleSecret`, `googleRefresh` | Central Google OAuth application and encrypted refresh token for Docs, Slides, Sheets, Drive and YouTube. |
| `publicOrigin` | Reserved application origin setting; the current build derives its callback and registration origin from the deployment. |

Google requires one-time consent by the account that owns the files and YouTube channel. Configure the OAuth redirect as `https://<studio-host>/api/google/callback`. The scopes are in `src/google.mjs`. Configure the consent screen and approved test/organisation users appropriately before sharing. The current upload is private; the owner makes it public after review.

Zoom must have the following granular admin scopes (and the account must have a compatible Zoom Events licence and hub access):

```text
zoom_events:read:list_hubs:admin
zoom_events:write:event:admin
zoom_events:read:event:admin
zoom_events:update:event:admin
zoom_events:read:list_registration_questions:admin
zoom_events:update:registraion_question:admin
zoom_events:read:list_ticket_types:admin
zoom_events:write:ticket:admin
zoom_events:read:list_tickets:admin
zoom_events:read:ticket:admin
zoom_events:read:list_sessions:admin
zoom_events:read:list_session_polls:admin
zoom_events:update:session_poll:admin
zoom_events:read:event_attendance:admin
zoom_events:read:event_registration:admin
report:read:list_webinar_polls:admin
```

`registraion_question` is the spelling in Zoom's documented scope. Events are `SIMPLE_EVENT` with `meeting_type: WEBINAR`. The app configures event-level questions, uses the existing default free ticket, publishes the event, then creates tickets through the Zoom Events API. It does not write registrants through the ordinary Zoom Webinars API.

## Storage and security

- `DB`: D1 stores drafts, jobs, users, sessions, settings, registrations and audit records.
- `FILES`: private R2 bucket stores uploads and rendered videos. No browser has bucket credentials.
- `JOBS`: Cloudflare Workflow runs long AI/publishing/report jobs after the tab closes. Mutating jobs are not automatically retried.
- `MEDIA`: isolated container runs FFmpeg with generated argument arrays, not user-supplied shell commands.
- Session cookies are Secure, HttpOnly, SameSite Strict. Editor writes check origin and CSRF. Public registration checks approved origins and rate limits.
- Registration is allowed only for an event already stored in this database with registration open. Browser-supplied event IDs, ticket types and question definitions are ignored.
- The two answers are required and checked against the saved choices. Consent records the exact wording and timestamp. It is a custom Zoom question; this does not set Zoom's separate native marketing-consent report field.
- Full partner/source/UTM values are retained in Studio. Zoom's source field receives a sanitised 16-character label. Partner collisions after truncation can occur in Zoom's source view; use the full Studio tracking data when distinguishing them.
- Each event/email has one durable registration claim. Confirmed repeats don't send another notification. Unknown outcomes are reconciled against Zoom before any further submission.
- Logs contain request IDs, route/status and error codes, not names, email addresses, passwords or registration payloads. Audit records are in D1; infrastructure logs are in Workers Observability.
- The local preview replaces the auth adapter only in an ignored development bundle. It has a synthetic account and must never be deployed. Production is built from `src/worker.mjs` with the real auth adapter.

## Templates

`templates/panel` is the exact recovered brand-plan source; `templates/fireside` is the original two-guest registration design; `templates/debate` is the exported webinar95 design. Source CSS is preserved. The build makes font URLs relative, and the renderer fills content slots without combining stylesheets. The common registration transport and accessible form controls are regenerated from the saved definition.

Uploaded images are copied into a live draft so it owns its files independently of the practice page. Publishing validates actual image bytes and bundles every selected image, font and script into the static folder. It refuses to overwrite a folder owned by another publishing process.

The panel supports 2–4 guests plus the host; its grid count adapts while preserving card styling. Fireside and debate use two featured people. The main image slot belongs to the panel; debate has an optional divider image. Speaker crops are editable. The original Playfair font licence remains with the templates.

## Acceptance checks before team release

- Deploy the private Studio, create an admin, sign out/in, create an editor and verify that the editor cannot retrieve connection values or change team access.
- Create a practice event in the approved Zoom hub. Check its title, future date, timezone, duration, free ticket, two questions and exact consent wording.
- Register through the actual practice page. Verify the Zoom ticket, both answers and consent. Confirm receipt of exactly one joining email. Repeat the submission and simulate a lost response; verify no additional ticket or notification.
- Create a live copy, confirm it has a new Zoom ID, test it and publish a new folder. Verify the domain page, every image/font, registration and partner attribution. Do not consume a production number merely to test deployment.
- Check laptop/mobile and light/dark OS settings. Confirm the form heading/date stay aligned and every selected image loads.
- Generate preparation materials from a real historical brief and prep transcript; compare the agenda, slides, guide and polls with human-produced versions. Confirm timings and unresolved issues.
- Save polls into the new practice session and read them back from Zoom. Live launching is performed by the producer.
- Render a short disposable video, then a realistic webinar. Check trim boundaries, cuts, intro/outro, sound and synchronisation. Test interrupted uploads and a closed browser tab. Verify the private YouTube upload.
- Compare report totals, consent, attendance, poll results and partner segmentation against a completed webinar's verified exports. Review the client draft; do not automatically send it.

## Remaining product limits

Until these are addressed and tested, this is an internal build, not a completed team release: importing an existing event is not implemented; Zoom panelist invitations and all on-the-day session settings need an explicit account-appropriate configuration path; live pages are locked rather than supporting versioned edits; report response fields must be verified against the real account; advanced segmentation and archive/recording-page updates are not implemented. Google slide styling uses a clean base layout and still needs the team's approved deck master. Large-file transcription and resumable YouTube processing need real media tests. The UI does not imply that any of these checks have passed.
