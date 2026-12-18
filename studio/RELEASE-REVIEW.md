# Webinar Studio release review

## Implemented in this revision

- New webinars start with empty content and no date. The operator can explicitly choose example or saved content. The template picker labels Panel as the most common choice.
- Removed the old-event heading, Draft badge, More menu, sponsor field, general notes, image description and speaker notes from the editor. Tracking has its own step.
- Replaced the damaged Erin PNG with a validated JPEG. Previously published practice pages using the exact damaged blob receive the repaired portrait without recreation.
- Photo controls include horizontal position, vertical position and zoom. Image imports accept direct image links and public Unsplash/Pexels photo pages, validate the returned file, store an owned copy and show a preview. LinkedIn/company profile imports remain editable and explain sign-in walls rather than inventing details.
- Registration allows zero, one or two questions. The consent wording and all included answers are checked against the saved Zoom definition.
- The operator can send a test registration to their own signed-in email, see explicit verification, and remove only the exact test ticket created by the app. A previous manual registration is never adopted as a deletable test.
- Photo/copy changes reuse the Zoom event and preserve registration evidence. Schedule or question changes update the existing event; changed registration questions require a new check. Definite creation rejections can be retried after correcting the date, without cloning the webinar. Uncertain writes still require reconciliation.
- Saved webinars can be removed, with a separate warning and opt-in to delete the app-owned Zoom event. Existing Google files and published page files are retained. Deleting the Zoom event closes registration.
- Confirmation messages have padding on the white panel. Existing practice HTML receives this repair too.
- Session preparation produces a consistent agenda, facilitator guide and separate poll document with Ana Isabel's contact details. The default is an introduction, three discussion sections, Q&A and close. A prep transcript revises the same saved materials.
- Drafts suggest 5–6 live polls, ending with Next steps. Upload requires review and verifies exact wording, answer choices and active status in Zoom while retaining unrelated polls.
- Google exports copy the actual document/presentation templates into an event folder within the chosen client folder. Re-export updates the same IDs. Tracking spreadsheets use the same event folder.
- Speaker introductions reuse supplied bios or look for evidence in previous Google agenda documents. Missing evidence is flagged; current approved titles take precedence over old documents.
- The slide export uses the real source master/logo and editable event content. Registration charts use actual response counts and show missing responses; no results are invented.

## Validation completed

- `npm test`: 72 passing unit, integration and DOM interaction checks.
- `npm run build`: passed.
- Native Google API trials successfully created and updated all three documents, including the agenda table with fixed column widths and repeated header rows. PDF rendering was checked visually.
- A native Google Slides export successfully used the source master/logo and removed the original event-specific slides. Exported PDF was reviewed.
- No Zoom event or registration was created during this revision's tests; Zoom writes were tested against isolated fixtures.

## Required before live release

1. Authorise the approved Cloudflare deployment connection, then apply migration `0006_lifecycle.sql`, build and deploy the separate Studio Worker. Do not change the existing webinar router, DNS or numbered pages.
2. Connect the team's Google OAuth application centrally (Docs, Slides, Sheets and Drive APIs and access to the template/client folders). The Google connector used for development trials is separate from the application's OAuth connection.
3. Complete the signed-in desktop/mobile browser review and one isolated Zoom lifecycle test. The execution environment's Chromium binary was unavailable and browser downloads were blocked; local visual browser checks are not claimed as passed.
4. Verify the Zoom poll permissions with an isolated event. Inactive or mismatched polls must not be reported as verified.
5. Review the slide appearance. Several original template slides are flattened images containing old titles and speakers. The current editable export preserves the real logo/master and sequence, but does not yet exactly reproduce the source's motion-background title and speaker compositions. Do not describe it as a pixel-identical template replacement.
6. Configure and verify the Zoom email sender display name if the account supports it. Lorna's user account has not been renamed. The current API integration does not change the email From display name.
7. Repeat the chart comparison with a real historical registration export. The calculation tests use labelled synthetic data; no historical answer counts have been inferred from images.

## Deployment order and recovery

Apply `npm run db:migrate`, run `npm run build`, then `npm run deploy` after deployment access is explicitly approved. Migration 0006 is additive. If a Worker rollback is needed, keep the new columns and lock table; do not remove existing webinar or registration data. Deploying these changes does not migrate the registration service or webinar95 and does not require a paid plan or video processor.
