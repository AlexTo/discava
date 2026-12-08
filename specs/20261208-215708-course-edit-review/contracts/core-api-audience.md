# Contract: core-api and shared readers, the learner and reviewer audiences

`packages/apis/core-api`, `packages/databases/core-table`, `packages/common/server-utils`, `packages/events`.

## The rule (core-table)

- `isShown(record, audience?)` and `filterEffectivelyVisible(curriculum, { audience? })` in `helpers/curriculum.ts`. `audience` defaults to `'learner'`, which leaves out records with `awaitingReviewSince` (data-model.md "Who learners see").
- `isOpenFreePreview` uses the learner audience, so a waiting lesson is never a free preview.
- Progress (`helpers/progress.ts`), the course outline (`helpers/course-outline.ts`), certificate criteria (`helpers/certificate-criteria.ts`) and analytics reads (`helpers/analytics-reads.ts`) use the learner audience. Their code doesn't change, because the default applies; T005's tests show it.

## Media (common-server-utils)

- `playableManifest(item, audience?)` and `playableVersion(item, audience?)` in `src/media-keys.ts`: a learner gets `previousS3Key` while `replacementAwaitingReviewSince` (or a preview's `awaitingReviewSince`) is set.
- A new `playableFile(item, audience?)` gives a learner `previousFile` while it is set, and nothing while a replacement is held without one.
- While a replacement is held with no approved version, `playableManifest` gives a learner nothing.
- A new `learnerDurationSeconds(item, audience?)` gives a learner `previousDurationSeconds` while a replacement is held.

## core-api procedures

Each procedure that calls `isShown`, `filterEffectivelyVisible` or `isOpenFreePreview` today (about 32 call sites, in `procedures/course.ts`, `content-item.ts`, `quiz.ts`, `completion.ts`, `assignment.ts`, `certificate.ts`, `video-question.ts`, `free-preview.ts`, and `helpers/free-preview.ts`, `transcript-access.ts`, `discussion-access.ts`, `discussion.ts`) passes `audience: access === 'reviewer' ? 'reviewer' : 'learner'`, where `access` is what `requireLearnerOrReviewer` returned. A procedure that only serves learners, or a public one, passes nothing.

A test in `helpers/course-access.test.ts` lists every core-api call site and fails when a new one doesn't pass an audience or say why not, as the admin course review spec's reader-or-writer test does.

Changed outputs, reviewer only:
- `course.view`: each module, lesson and content item adds `change?: 'new' | 'replaced'`.
- `course.reviewLanding`: adds `proposed?: { title?, description?, imageUrl?, learningOutcomes?, requirements? }` and `preview.change?: 'new' | 'replaced'`.
- `contentItem.videoUrl`, `contentItem.fileUrl` and the preview's video URL: input adds `version?: 'current' | 'approved'` (default `'current'`). It is ignored for learners, who always get the approved version.

`asStudentContentItem` (`helpers/playback.ts`) takes the audience. For a learner, a held item shows `learnerDurationSeconds` and `playable` from the learner's manifest, or `previousFile`'s `fileName`, `fileSize` and `mimeType`, never the replacement's.

The preview's duration goes through `learnerDurationSeconds` too: `course.publicView` and `course.view`'s `preview.durationSeconds` (`procedures/course.ts:262-263`), which the page renderer shows (`page-renderer/render-course.ts:254`), and the free preview (`helpers/free-preview.ts:74`).

Learner outputs don't change shape. A waiting record is `NOT_FOUND` to a learner, as a hidden one is today.

## Events

- `events/src/progress/progress-recalculation.ts` `changesWhatStudentsSee`: also compares `awaitingReviewSince`.
- `core-table/src/helpers/course-outline-stream.ts`: the change test adds `awaitingReviewSince`.
- `events/src/search/transcript-actions.ts`: adds `awaitingReviewSince` and `replacementAwaitingReviewSince`, and `shownOf` treats `awaitingReviewSince` as not shown. The outline's `isShownImage` does the same. `transcript-sync.ts` indexes the learner's playable version.
- `events/src/media/transcode-outcome.ts` `applyTranscodeOutcome`: on `COMPLETE` for an item with `replacementAwaitingReviewSince`, or a preview with `awaitingReviewSince`, it *holds*, whether or not there is an approved version. It sets `ready` and the new `s3Key`, keeps `previousS3Key` and the approved version's caption tracks, and doesn't retire the previous version, through `media-hold.ts`. Otherwise it behaves as today.
- `core-table/src/helpers/caption-tracks.ts`: the 10-track cap in `applyAdd` counts per version.
