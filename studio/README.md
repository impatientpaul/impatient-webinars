# Impatient Webinar Studio

An internal app for creating and publishing webinar landing pages, configuring Zoom, preparing session materials and producing post-event reports. Colleagues use one Studio login; an administrator connects the services once.

## Current release

Deployed at https://impatient-webinar-studio.paulsimms.workers.dev/ on Cloudflare Workers, Workflows and D1. It uses the Free plan. R2 and Containers are not configured or required. Existing webinar pages, routing and registration services are unchanged.

The live checks passed for administrator setup and sign-in, all three practice-page previews, image upload and readback, copying a practice page to a separate live draft, and sign-out. The earlier disposable interface-test accounts and drafts were removed afterwards.

The separate Studio Zoom app is now active and centrally connected. On 17 December 2026, Studio created one labelled practice event for 10 February 2027 at 15:00 London, configured both registration questions and consent, opened registration, and registered the acceptance tester. Readback verified the ticket, both answers, consent and tracking source. A repeated submission returned `already_registered` without a second ticket. One matching Zoom confirmation email was found in the tester's inbox. The practice event remains for review. The owner uses their permanent work-email account. No webinar number was allocated and existing webinars were unchanged.

**Real Zoom registration and deployed practice publishing have passed.** The normal signed-in publishing action created a dedicated practice branch and a pinned static page. Readback matched every served file to its GitHub blob, including the images, styles, JavaScript and font. Checks also confirmed two questions, required consent, the full country list, private practice access, tracking-query preservation and no provider branding. Repeating the existing registration confirmed success without another ticket, and Zoom readback verified the answers, consent and tracking again. The repository's `main` branch remained unchanged and there were no number reservations.

The repository-scoped GitHub publishing credential is stored as an encrypted Worker secret, with Contents read/write for `impatientpaul/impatient-webinars` and an expiry of 17 March 2027. The owner has set a permanent password. Google import/export still needs its central OAuth connection. Drafting uses the configured OpenAI key when present, or the Workers AI binding on Cloudflare's Free plan. The free allowance has a daily limit; the app reports an unavailable service without changing saved work when that limit is reached. The existing Impatient Webinar Registration app is unchanged. Studio remains an internal acceptance build, not ready for team release.

The preparation, live poll and reporting stages are now implemented under `/api/webinars/:id/production`. Video editing, transcription and YouTube uploading remain excluded. Existing video-service arrangements are unchanged. The old preparation/report route names remain disabled; use the new production routes.

The Studio interface uses a separate black workspace with plain-language setup steps. Saved webinars show their type, date, status and continuation action. Template choices are loaded again after sign-in, fixing the first-login chooser failure. Every user can edit their display name in Settings; service credentials sit inside an administrator-only disclosure.

## Daily workflow

1. Choose “Create a test webinar” to learn the process, or “Create a real webinar” for an upcoming event. Choose the template once. Both start blank, with an option to copy a previous webinar’s content and photos.
2. Work through Webinar details, Speakers & images, Registration form, and Test & publish. Each step saves your changes before moving on.
3. Review up to two registration questions and consent wording. Studio creates a separate Zoom event.
4. Test registration, verify the signed-out email link and native access, then compare the saved lobby text. See [Guest access and matching lobby copy](#guest-access-and-matching-lobby-copy).
5. Publish the test page, or publish the real page after its registration check. Studio assigns a webinar number only to a real page. To reuse a test draft, choose “Create a real copy”.

6. Open **Prepare the session** for the draft agenda, final pack after the prep call, and live polls. Notes can be pasted or uploaded as text/transcript files. Review polls before uploading; Studio reads them back and preserves unrelated Zoom polls.
7. Open **After the webinar** to load Zoom results or CSV exports, add discussion notes and create a report and email drafts. Test webinars also offer clearly labelled fictional data. Email drafts are never sent. Audience exports distinguish confirmed consent from missing or conflicting answers.

Preparation outputs are saved separately from the locked event definition. Guides and slides have print/PDF views. Google export is offered only after the central connection is configured; repeated exports of an unchanged pack reuse the same files, and changed packs create a new version so manual edits to older files survive.

Practice pages use `/practice/<uuid>/` and never allocate a webinar number. The “Test publishing” step writes the exact static page bundle to its own `studio-practice-<uuid>` branch, reads back its file manifest, and serves the pinned files through the signed-in practice URL. It never updates `main`. This step passed its deployed acceptance run on 17 December 2026. Practice copy and images are saved in the GitHub repository, so use past or approved public material when testing. A live copy starts without a Zoom ID, ticket ID or carried-over test result. It owns a separate copy of its images.

## Deployment and administrator setup

Requirements: Node 24, npm and a Cloudflare deployment connection with Workers, Workflows and D1 access.

```sh
cd studio
npm ci
npm test
npm run build
npm run db:migrate
npm run deploy
```

The D1 database already exists in Paul's Cloudflare account. Its identifier is in `wrangler.jsonc`. Don't create another database when updating this deployment.

Two infrastructure secrets, three Zoom connection secrets and the GitHub publishing secret are configured on the Worker. Their values must never be put in GitHub, client-side code or logs.

| Variable | Purpose |
| --- | --- |
| `SETTINGS_KEY` | Random encryption key, at least 32 random bytes. Protects connections and registrant details. Back it up securely: losing it makes that data unreadable. |
| `BOOTSTRAP_TOKEN` | Random setup code for creating the first administrator. Remove it after setup. |
| `ZOOM_ACCOUNT_ID` | Zoom account identifier for the separate Studio app. |
| `ZOOM_CLIENT_ID` | Client identifier for the separate Studio app. |
| `ZOOM_CLIENT_SECRET` | Server-to-Server OAuth secret for the separate Studio app. |
| `GITHUB_TOKEN` | Configured repository-scoped publishing credential; expires 17 March 2027. |

Create the first administrator on the initial setup screen, then connect the services in Settings. Colleagues don't need Cloudflare or repository credentials. The Studio interface can later use a separate company hostname without changing existing webinar routing.

## Central connections

Connection values entered through Settings are encrypted in D1. Centrally managed Worker secrets override their corresponding D1 values and can't be replaced by the Settings form. The interface returns presence flags, not saved secrets.

| Setting | Use |
| --- | --- |
| `zoomAccount`, `zoomClient`, `zoomSecret` | Zoom Server-to-Server OAuth account, app ID and app secret. |
| `zoomHub` | Approved hub where Studio creates Zoom Events. |
| `githubToken` | Repository-scoped credential with contents read/write for `impatientpaul/impatient-webinars`. Required for publishing. |
| `openaiKey`, `openaiModel` | Optional copy and question suggestions. Manual copy and questions work without this connection. API usage is separate from ChatGPT subscriptions. |
| `googleClient`, `googleSecret`, `googleRefresh` | Shared Google OAuth app and refresh token for private Doc imports and native Docs, Slides and Sheets exports. |
| `googleConnection` | Connected account name/email, connection time, administrator and granted scopes. No access token. |

### Google setup (administrator only)

The Google Cloud Console currently returns HTTP 403 to the cloud browser. The integration is deployed, but the live OAuth client/consent and actual private-Doc and Drive export checks are still outstanding. A ChatGPT Google Drive connection cannot be reused by this standalone app.

1. In Google Cloud, create/select a project in the Impatient Health Workspace organisation. Enable Google Drive, Docs, Sheets and Slides APIs.
2. Configure Google Auth Platform with the app name **Impatient Webinar Studio**, a company support/contact email and **Internal** audience. Internal avoids the seven-day refresh-token lifetime of an External app left in Testing. If the project isn't in the Workspace organisation, resolve that with its administrator; don't silently switch to external testing.
3. Create a **Web application** OAuth client. Add exactly `https://impatient-webinar-studio.paulsimms.workers.dev/api/google/callback` as an authorised redirect URI. No JavaScript origin is needed for this server-side flow.
4. Download the client JSON. In **Settings → Google Drive**, select the file and choose **Save Google setup**. Its contents go only to the authenticated app and are encrypted in D1; they aren't returned, logged or committed. Never post this file in Slack or source control.
5. Choose **Connect team Google account**, use `paul@impatient.health` and approve the requested permissions. The connection uses that account’s existing file and folder access, including accessible shared drives. Files aren't made public or reshared.

The app requests `documents`, `presentations`, `spreadsheets` and full `drive` OAuth scopes with offline access. Full Drive access is intentional: Paul requested access to existing company files, not only files created by the app. It requests no Gmail, Calendar, YouTube or domain-wide-delegation access. Existing Drive sharing permissions still apply to people opening the resulting files in Google.

Only active administrators can configure or reconnect Google. The callback is short-lived, single-use, bound to an HttpOnly browser nonce, and verifies the administrator and connected Drive account. Cancelled or incomplete consent preserves the working connection. A central refresh token takes precedence over legacy personal tokens. Google may require an administrator to reconnect after revocation or account-policy changes; colleagues don't connect separately.

### Invite a colleague

In **Settings → Invite a colleague**, enter their name and work email and choose **Create invitation link**. Send it privately. It expires after 72 hours and works once. Creating another link for a pending account replaces the first. Only the token hash is stored; the token travels in a URL fragment, not server access logs. Active accounts and administrator passwords can't be overwritten by invitations.

The colleague opens the link, chooses a password of at least 14 characters and is signed straight in as an editor. They can create and publish webinars but can't change service connections or add users. No additional Zoom, GitHub, Cloudflare or Google connection is required. Studio sessions last 12 hours, so a later visit may require the same Studio login again. Opening native Google files uses their usual Google Workspace account and its existing sharing permissions.

Before team rollout, finish Google consent, import a private Doc as an editor, export the three materials into a test event folder, verify the saved files and repeat export to confirm file reuse. Automated tests cover shared-token use, callback replay/binding/roles, incomplete consent, private multi-tab parsing, credential non-disclosure and invitation activation.

Zoom needs a compatible Zoom Events licence and access to the selected hub. The core workflow uses these granular scopes:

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
```

`registraion_question` is Zoom's documented spelling. The live single-session question API uses `answers` for choice arrays, while the published Events reference calls them `options`. Studio supplies both aliases and checks the exact saved choices, types and required flags before opening registration. Confirm the available scopes in the account during setup. Studio creates `SIMPLE_EVENT` events with `meeting_type: WEBINAR`, configures questions, checks the free ticket, publishes the event and creates tickets through Zoom Events. It doesn't register people through the ordinary Zoom Webinars API.

## Storage and safeguards

An existing account can receive a one-use password setup link without sharing a password. Run `node scripts/account-setup-link.mjs <existing-email>` from `studio`, then apply its `.local/account-setup.sql` using Wrangler against the Studio database. Share the URL from `.local/account-setup.json` privately with that account's owner. It expires after one hour; its token stays in the URL fragment and only a hash is stored in D1. Completion preserves the account's role, revokes its old sessions and consumes the link. The script never creates a user or changes permissions. Delete the local link file after handoff.

D1 stores users, sessions, drafts, settings, jobs, registration records and image data. Images must be PNG, JPEG or WebP and no larger than 15 MB; their bytes are checked before use. Images use the same finite database allowance as other records. Workflows perform the core background jobs.

Session cookies are Secure, HttpOnly and SameSite Strict. Editor writes check origin and CSRF. Registration accepts only a stored event whose registration is open; client-supplied event IDs and ticket definitions aren't trusted. The two answers are validated against their saved choices. Consent stores the wording and timestamp and is sent as a Zoom custom question, not Zoom's separate native marketing-consent field.

A durable event/email claim prevents repeated confirmed submissions from sending another notification. Unknown outcomes are checked against Zoom before another submission. Event creation also claims the request before contacting Zoom; a lost response blocks creation of a second event until the first is reconciled.

Full partner, source and UTM values are retained in Studio. Zoom receives a sanitised 16-character source label, so long labels can collide there; Studio retains the full values. Tracking links can be downloaded as CSV, or created in Google Sheets when connected.

Application error logs contain request IDs, routes, status and error codes, not registration payloads or secrets. Audit records are in D1; infrastructure logs are in Workers Observability.

## Templates and publishing

The panel template is the recovered brand-plan source; fireside uses the original two-guest design; debate uses the exported webinar95 design. Original styles are preserved, with content slots and the common registration transport filled from the saved definition. Fonts and images are bundled into the published static folder.

The panel supports two to four guests plus a host. Fireside and debate feature two people. Speaker crops can be adjusted. The panel has a main-image slot; debate has an optional divider image. The original font licence remains with the templates.

Publishing requires a verified Zoom registration and confirmation of the joining email. Studio reserves a number only at publication and refuses to overwrite a folder belonging to another process. Existing pages stay untouched.

## Production stages and checks

A deployed Cloudflare Workflow trial on 17 December 2026 generated the draft and final 60-minute session packs, three live poll drafts, and a sample report with five unique registrants, three attendees and two no-shows. It saved the resulting client, attendee and no-show email drafts. This trial used only an isolated, unnumbered practice draft: no Zoom event, registration, email or user account was created.


Migration `0005_production.sql` adds versioned production state. Notes are validated separately from generated outputs; the client cannot replace report statistics or encrypted source data. Imported audience data is encrypted with `SETTINGS_KEY`. AI report requests receive aggregate results, not attendee names, email addresses or individual consent records. All report totals, missing-data labels and audience CSVs are calculated in code. Discussion notes remain organiser-supplied evidence.

Live poll publishing uses `zoom_events:read:list_session_polls:admin` and `zoom_events:update:session_poll:admin`. Both were explicitly approved by the owner and saved on the activated Impatient Webinar Studio Zoom app on 18 December 2026. They are persistent app permissions, not per-session or per-webinar approvals. Upload and exact readback of six polls passed on the isolated panel practice event. Reuse these permissions for future webinars; do not remove them during cleanup.

Zoom report imports need `zoom_events:read:event_registration:admin` and `zoom_events:read:event_attendance:admin`. The report scopes still need verification and live acceptance checks. Live poll response imports are not complete; reports explicitly omit unavailable poll findings.

58 automated checks currently cover the core flow, template selection, saved notes across stages, exact agenda duration, HTML escaping, incomplete drafts, optimistic locking, poll reconciliation without duplicate writes, consent/attendance uncertainty, CSV formula escaping and aggregate-only AI report inputs.

## Checks still required before team release

- Complete the deployed editor access check. The owner has set a permanent password; automated checks cover role restrictions, CSRF and setup-link expiry/reuse.
- Complete a browser-driven acceptance pass with the owner's permanent account. The deployed registration API has passed real Zoom event, ticket, question, consent, tracking and email checks. Duplicate and lost-response handling also have automated regression coverage.
- Production company-domain publishing needs a separate acceptance check before releasing a real numbered page. Practice publishing has passed without consuming a number or changing `main`.
- Review laptop/mobile and light/dark OS settings with real event content.

Known limits: importing an existing Zoom event isn't implemented; Zoom panelist invitations and account-specific production settings need further configuration; published pages are locked rather than supporting versioned edits. These remain visible release limitations, not completed capabilities.

## Guest access and matching lobby copy

This release candidate applies to pages published by Studio. It does not migrate existing registration services, change Zoom account restrictions, amend existing tickets or contact attendees. No new D1 migration or mandatory app scope is required.

### Before exposing the landing page

1. In a practice draft set up Zoom. Studio checks the event name, tagline and schedule against the approved page, then requires one published webinar session. Zoom itself must be published to test tickets. Keep all promotion on hold until the landing page passes the remaining checks.
2. Use **Send test registration**. Both the test and real form request a personal Zoom notification with `fast_join: true` and `registration_needed: false`. The test checks the same ticket, external ID, answers, consent, source, guest mode and personal link. Where ticket detail is ambiguous, Studio attempts the existing Zoom registrations report for the same email and ticket ID. Missing permission or ambiguous data cannot silently pass the test.
3. In a signed-in browser, open the Zoom lobby editor from Studio. Replace any previous copy with the current landing page body without emphasis marks. Save, reopen and copy the URL and the actual saved **About this session** text back to Studio. Studio compares the URL to the exact event and the text to the full approved body, ignoring whitespace. This browser step matters because the [Zoom Events session update API](https://developers.zoom.us/docs/api/events/) excludes the rich-text editor. An event description readback alone cannot verify the lobby.
4. In Zoom inspect **Links & Event Access** for the native route. Check that guest access is enabled and that Security at Join does not add an account or code requirement. Keep intentionally restricted events private. Do not weaken an access policy to make this test pass. Then open the emailed personal link in an isolated browser signed out of Zoom. Confirm the correct event is displayed without login or another form. Never paste a personal link into Studio. An authorised browser operator can do these checks. These are signed-in attestations, not automatic access to the inbox or native Zoom editor.
5. Confirm both checks in Studio, publish within 24 hours and only then remove the automatic test registration. Both practice and public publication re-read the event, session, form, consent and ticket type. Changes to the schedule, title or registration form require a fresh test. Body copy changes require a fresh lobby comparison. A mismatch blocks publication. No public attendee has an extra field or click. A successful pre-event check cannot establish live attendance.

### During registration

Studio requests a background ticket readback for every new live registration. In **Test & publish**, a warning links to a private CSV with the ticket ID, check time and reason for each inconclusive or failed readback. Review affected tickets against Zoom's registration report and Guest Join settings. A missing response is not proof that an attendee was blocked. These are historical warnings. The check does not cancel, recreate or resend tickets, disclose their private URLs, poll the mailbox, or prove delivery. If a check fails, inspect the original registration first. Never retry a batch of accepted tickets.

### Release acceptance

Build with Node 24 and the pinned dependencies. Run `npm run build`, `npm test` and `node scripts/check-deploy.mjs` in this directory. The last command is a Wrangler dry run. Before a production rollout, repeat the above in an isolated practice event on the intended Zoom account, deliberately supplying stale lobby text once. Check the actual email, calendar link and signed-out path. Do not announce a production fix until that acceptance run passes.
