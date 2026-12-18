# Impatient webinar pages

This repository publishes the numbered Impatient Health webinar landing pages at `www.impatient.health/webinars/webinarNN/`, and holds the small Cloudflare program (`worker/`) that serves them and sends registrations to Zoom.

Anyone with write access to this repository can publish a webinar. You don't need Cloudflare, Zoom developer access or any particular AI tool. Claude or another assistant can do these steps for you, but a person can do every one of them in GitHub.

## Create a new page

1. Copy `templates/panel` for a panel webinar or `templates/fireside` for a two-person conversation.
2. Rename the copy `webinarNN`, using the next number in the sequence.
3. Replace the sample copy, dates and images in `index.html`.
4. In `event-config.js`, put the Zoom event ID, the two registration questions with their answers, and the consent wording. They must match the Zoom event exactly, word for word.
5. Open a pull request into `main`. The automatic check confirms the settings are complete.
6. Merge it. GitHub Pages publishes the page and the registration settings go live within a few minutes.

The registration form only ever registers people for the Zoom event named in that folder's `event-config.js`. What a visitor's browser sends can't change the event, the questions or the consent wording. Partner and campaign links (`?partner=`, `?source=`, `?partner_id=`, `?utm_source=`) set Zoom's registration source; Zoom receives the first 16 letters and numbers, so keep each channel's label distinct within its first 16 characters.

## Rehearsals

A folder named `test-<name>` (for example `test-rehearsal`) is served at `www.impatient.health/webinars/test-<name>/`. It isn't linked from anywhere and isn't part of the number sequence, but anyone with the address can open it, so use test Zoom events only.

## What's where

- `webinar84`–`webinar97`: GitHub-hosted pages. `webinar95` is the Oxford debate, now kept here as an ordinary folder.
- `webinar1`–`webinar83`: older WordPress pages, served unchanged by the existing site.
- `worker/`: the router and registration service. `build-events.mjs` turns every page's `event-config.js` into the list of events that can take registrations.
- `.github/workflows/webinar-worker.yml`: checks every pull request; deploys the live router when `main` changes, and a staging copy (test pages only) from `claude/**` or `rehearsal/**` branches.

No passwords, tokens or Zoom credentials belong in this repository.

## If something goes wrong after a router change

Don't use GitHub's Revert button for this: reverting removes the deploy workflow too, so Cloudflare would keep running the faulty version.

1. Find the version to restore in Cloudflare (Workers & Pages → `impatient-webinar-router` → Deployments). Each deploy from GitHub is labelled with its commit, for example "GitHub 6fbade0". The router that ran before this repository took over is `3f56ebdd-43a4-4a48-ac7f-cbb86ddd89ea`.
2. Either use Cloudflare's own Rollback button on that version, or in GitHub run Actions → "Roll back webinar router" with that version ID.
3. Check `https://www.impatient.health/webinars/router-version`. It shows the live commit; the pre-repository router answers with a 404 page.

A rollback only changes which version Cloudflare runs. Fix the problem in the repository afterwards; the next merge deploys again.

## Repeat sign-ups

If someone submits the form twice, the router remembers the first sign-up for 24 hours (as a one-way hash of the event and email, no personal data) and doesn't send it to Zoom again, so only one confirmation email goes out. When the Zoom app is allowed to list tickets (`zoom_events:read:list_tickets:admin`), the router also checks Zoom itself.

## One-off setup (account owner only)

1. Cloudflare: create an API token with the "Edit Cloudflare Workers" template, limited to the account that holds `impatient.health`, and save it in this repository under Settings → Secrets and variables → Actions as `CLOUDFLARE_API_TOKEN`.
2. Zoom: in the Zoom App Marketplace, use a Server-to-Server OAuth app owned by the company Zoom account, with Zoom Events ticket permissions. Enter its Account ID, Client ID and Client Secret in Cloudflare (Workers & Pages → `impatient-webinar-router` → Settings → Variables and Secrets) as the encrypted secrets `ZOOM_ACCOUNT_ID`, `ZOOM_CLIENT_ID` and `ZOOM_CLIENT_SECRET`. Do the same for `impatient-webinar-router-staging`.
3. Give each person their own GitHub account with write access to this repository. Don't share logins.
