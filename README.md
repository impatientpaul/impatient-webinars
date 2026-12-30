# Impatient webinar pages

This repository publishes the numbered Impatient Health webinar landing pages at `www.impatient.health/webinars/webinarNN/`.

## Create a new page

1. Copy `templates/panel` for a panel webinar or `templates/fireside` for a two-person conversation.
2. Rename the copy `webinarNN`, using the next number in the sequence.
3. Replace the sample copy, dates and images in `index.html`.
4. Put the Zoom event ID, two registration questions and consent wording in `event-config.js`.
5. Supply the UTC end time in `event.ends_at` for the optional time hold. Confirm that dates, speakers and any downloads are for this event. Cases of reused assets must have explicit approval.
6. For a public webinar on the existing registration service, verify the exact Zoom event allows guests, add its ID to the server's PUBLIC_GUEST_EVENTS list, then deploy that service. Front-end input cannot grant guest access. Never change access for a restricted event to pass the check.
7. Before release, compare the saved Zoom Lobby → About this session with the approved description. Check session resources, speakers, polls and both registration pages. A previous event is never a source for these fields. Use a controlled test mailbox and verify answers, consent, source, guest-ticket access and the emailed invitation and calendar link signed out. Stop on any mismatch. Repeat after an edit.
8. Commit the checked folder to `main`. GitHub Pages publishes it automatically. Confirm the live page matches the reviewed build before directing any traffic to it.

The registration form sends each completed registration to the correct Zoom event. Partner and campaign tracking parameters are retained. No Zoom or Cloudflare credentials belong in this repository.

`webinar84` to `webinar93` are archive pages using the standard panel layout. `webinar94` is the archived Within3 fireside chat. Existing WordPress pages up to `webinar83` and the live Oxford debate at `webinar95` are routed separately and aren't changed by edits here.
