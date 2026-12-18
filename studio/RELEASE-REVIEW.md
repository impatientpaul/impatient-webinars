# Webinar Studio release review

## Implemented in this revision

- New webinars start with empty content and no date. The operator can explicitly choose example or saved content. The template picker labels Panel as the most common choice.
- The homepage uses the same cyan button styling for both test and real webinars. Sign-in clears stale errors. Pasted image links remain in the editor while another image is imported.
- Removed the old-event heading, Draft badge, More menu, sponsor field, general notes, image description and speaker notes from the editor. Tracking has its own step.
- Replaced the damaged Erin PNG with a validated JPEG. Previously published practice pages using the exact damaged blob receive the repaired portrait without recreation.
- Photo controls include horizontal position, vertical position and zoom. Image imports accept direct image links and public Unsplash/Pexels photo pages, validate the returned file, store an owned copy and show a preview. LinkedIn/company profile imports remain editable and explain sign-in walls rather than inventing details.
- Registration allows zero, one or two questions. The consent wording and all included answers are checked against the saved Zoom definition.
- The operator can send a test registration to their own signed-in email, see explicit verification, and remove only the exact test ticket created by the app. A previous manual registration is never adopted as a deletable test.
- Photo/copy changes reuse the Zoom event and preserve registration evidence. Schedule or question changes update the existing event; changed registration questions require a new check. Definite creation rejections can be retried after correcting the date, without cloning the webinar. Uncertain writes still require reconciliation.
- Saved webinars can be removed, with a separate warning and opt-in to delete the app-owned Zoom event. Existing Google files and published page files are retained. Deleting the Zoom event closes registration.
- Confirmation messages have padding on the white panel. Existing practice HTML receives this repair too.
- Session preparation produces the agenda and facilitator guide from the original panel documents. Polls remain in both documents; there is no separate poll document. The agenda contains Ana Isabel's contact details. The default is an introduction, three discussion sections, Q&A and close. A prep transcript revises the same saved materials.
- Regular session timings and poll cues are calculated from that structure. Generated copy cannot add extra agenda sections, assign individual speakers as section owners, invent producer instructions or add unsupported preparation issues. Requested timing changes need evidence in the supplied prep notes.
- Drafts suggest 5–6 live polls, ending with Next steps. Upload requires review and verifies exact wording, answer choices and active status in Zoom while retaining unrelated polls.
- Google exports copy the actual document/presentation templates into an event folder within the chosen client folder. Re-export updates the same IDs. Tracking spreadsheets use the same event folder.
- Speaker introductions reuse supplied bios or look for evidence in previous Google agenda documents. Missing evidence is flagged; current approved titles take precedence over old documents.
- The slide export uses the real source master/logo and editable event content. Registration charts use actual response counts and show missing responses; no results are invented.

## Validation completed

- `npm test`: 85 passing unit, integration and DOM interaction checks.
- `npm run build`: passed.
- Native Google API trials updated two panel documents using a new fictional 18 February 2027 edition of the 5 November advertising webinar. The content came from the live app's generated final pack and reviewed polls. Speaker bios were reused verbatim from the matching historical manual guide. The export edits event-specific regions inside copies of the manual originals. Readback verified identical documentStyle and zero further content edits on repeated export. The six-page agenda and five-page facilitator PDF contact sheets were visually inspected. The agenda link points to the private test page. The obsolete standalone poll test file was moved to Trash.
- A native Google Slides export successfully used the source master/logo and removed the original event-specific slides. Exported PDF was reviewed.
- A signed-in browser test created one isolated PRACTICE Zoom event, sent one automatic registration to the signed-in operator and verified the ticket, both registration answers, consent and tracking source in Zoom. The confirmation email was independently read in Gmail before the email check was marked complete. The separate publication notification was not mistaken for a second registration email. Private practice publication succeeded without allocating a webinar number.
- A simulated prep-call update preserved the requested section title, discussion question and exact final poll wording/choices. Six polls were reviewed and saved through the UI. On 18 December 2026, after the owner explicitly approved the two persistent Zoom poll scopes, the app uploaded all six polls and verified their saved wording, choices, anonymity and active status. The UI reported “Verified in Zoom 18 Dec, 11:26”. Nothing was launched.
- The deployed homepage buttons were checked: both use rgb(0, 219, 255) with black text. Panel speaker, host and logo images decoded successfully. The historical main graphic loads but its overlaid text is cropped by the portrait cover treatment; its composition needs a further visual decision.

## Deployment and remaining acceptance checks

1. Deployment complete: migration `0006_lifecycle.sql` applied and Studio Worker version `cbb27a72-25d9-4c6b-bc7b-4581820050cd` deployed through Wrangler. Existing router, DNS and numbered pages were not changed.
2. Connect the team's Google OAuth application centrally (Docs, Slides, Sheets and Drive APIs and access to the template/client folders). The Google connector used for development trials is separate from the application's OAuth connection.
3. Signed-in desktop creation, registration and private publication passed. Complete the mobile review and exact-ticket cleanup. The test ticket is still present; no other registrations or drafts were removed.
4. Session-poll read/update permissions are saved on the account-level Impatient Webinar Studio app, which remains activated. These grants persist across sessions and future webinars unless an administrator removes them or deactivates the app. Live upload and exact readback passed on the isolated panel event. Event/ticket deletion and reporting permissions still need verification before claiming the full lifecycle works. Inactive or mismatched polls must not be reported as verified.
5. Review the slide appearance. Several original template slides are flattened images containing old titles and speakers. The current editable export preserves the real logo/master and sequence, but does not yet exactly reproduce the source's motion-background title and speaker compositions. Do not describe it as a pixel-identical template replacement.
6. Configure and verify the Zoom email sender display name if the account supports it. Lorna's user account has not been renamed. The current API integration does not change the email From display name.
7. Repeat the chart comparison with a real historical registration export. The calculation tests use labelled synthetic data; no historical answer counts have been inferred from images.

## Deployment order and recovery

Apply `npm run db:migrate`, run `npm run build`, then `npm run deploy` after deployment access is explicitly approved. Migration 0006 is additive. If a Worker rollback is needed, keep the new columns and lock table; do not remove existing webinar or registration data. Deploying these changes does not migrate the registration service or webinar95 and does not require a paid plan or video processor.

## Panel comparison outputs

Private QA folder: https://drive.google.com/drive/folders/1lMuN5QL_qB9z_ErJF6MnkDbeRvDS40CM

- Agenda: https://docs.google.com/document/d/1kgVhFPkwJo4ARoLnBEKjZgqu8QkCP3XiJya9bIx93P8/edit
- Facilitator guide: https://docs.google.com/document/d/1Ufu1otF46KSMvaBy4_ole6yUXn21sUQmcffKYWHjwnY/edit
- Slides: https://docs.google.com/presentation/d/11XjdbdpWc31DmqtVnn4qDQJs_6rkVgS_68B1AE26T6o/edit

The panel test now covers fresh generation and a simulated prep-call revision in the app, followed by native document rendering through the development connector. The correct historic registration questions were taken from the matching facilitator guide. The slides are the earlier native-template comparison, not a refreshed export of this new test. No historical response counts were inferred: the deck's result slides explicitly await a registration report.

The app database contains no Google OAuth settings. Connector-generated examples do not establish the app's own Google access. Google Cloud Console returned HTTP 403, so the app's one-click Google exports, source imports and tracking sheets remain unverified until its central OAuth connection is configured. Studio sign-in is now working; the user's password was not reset and no session was fabricated.
