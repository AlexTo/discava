# Data Model: Review of Changes to a Published Course

All records are in the core table, through `@discava/core-table` (constitution V). Decisions are in [research.md](./research.md) R-2 to R-4. There is no new entity and no new index.

## `course` (existing, two new attributes)

| Attribute | Type | Notes |
|---|---|---|
| `pendingLanding` | map, optional | **New.** Proposed landing page values: `{ since: string, title?: string, description?: string \| null, imageKey?: string \| null, learningOutcomes?: string[], requirements?: string[] }`. `null` holds a proposed removal (research R-2). Written by `course.update`, `updateLanding` and `updateImage` when the write is gated (R-1). Copied to the live attributes and removed by `approveCourseChanges` and by `approveCourse` on a taken-down course's resubmission. Fields removed by `course.undoLandingChange`; the map is removed when its last field is |
| `changesSubmittedAt` | ISO string, optional | **New.** Set by `submitCourseChanges`. Removed by `withdrawCourseChanges`, `approveCourseChanges`, `sendBackCourseChanges` and `takeDownCourse` |

Both are written only through core-table helpers (research R-13): `helpers/course-review.ts` for `changesSubmittedAt`, and a new `helpers/course-landing-change.ts` for `pendingLanding`, which `courseLandingWrites` and the title, description and image writes call. Neither is part of a key or index.

`course.updatedAt` changes with them, so the #1733 check sees a landing change made after the administrator opened the course.

## `module`, `lesson`, `contentItem` (existing, curriculum)

| Attribute | On | Type | Notes |
|---|---|---|---|
| `awaitingReviewSince` | all three | ISO string, optional | **New.** Set instead of `publishedAt` when a record is published for the first time by a gated write. Removed, and `publishedAt` set, only by approval. Hiding, archiving and restoring leave it as it is (R-2) |
| `replacementAwaitingReviewSince` | `contentItem` (video, file) | ISO string, optional | **New.** Set by a gated replacement of an approved item (a `publishedAt` and no `awaitingReviewSince`), whether or not it has a version learners can play or download (research R-2). Removed by approval or `undoReplacement` |
| `previousDurationSeconds` | `contentItem` (video) | number, optional | **New.** The approved version's duration, copied when a hold starts with an approved version, because the upload and `COMPLETE` overwrite `durationSeconds`. Learners are shown it while held. Removed by approval; put back by undo |
| `previousS3Key` | `contentItem` (video) | string, optional | Existing. Also kept after the replacement is `ready` while `replacementAwaitingReviewSince` is set |
| `previousFile` | `contentItem` (file) | map, optional | **New.** `{ s3Key, submissionNonce, fileName, fileSize, mimeType }` of the approved file while a replacement waits |
| `captionTracks` | `contentItem` (video) | existing | While a replacement is held, keeps the approved version's tracks beside the new version's. Each track already names its version's `nonce`. The 10-track cap becomes per version (research R-2) |

### Who learners see

`isShown(record, audience = 'learner')` in `core-table/src/helpers/curriculum.ts`:

```ts
type CurriculumAudience = 'learner' | 'reviewer' | 'instructor';

isShown(record, 'learner')  // visible && !archivedAt && !awaitingReviewSince
isShown(record, 'reviewer') // visible && !archivedAt
```

`filterEffectivelyVisible(curriculum, { audience })` applies it to every level, as today. `'instructor'` is only used by the editor's "what learners will see after approval" preview and equals `'reviewer'`.

`playableManifest(item, audience)` and `playableVersion(item, audience)` in `common/server-utils/src/media-keys.ts`:
- for a learner, `previousS3Key` (or nothing, when the hold has no approved version) while `replacementAwaitingReviewSince` is set, otherwise as today;

`learnerDurationSeconds(item, audience)` in the same file gives a learner `previousDurationSeconds` while a replacement is held, and `durationSeconds` otherwise.
- for a reviewer or instructor, today's rule, or with `version: 'approved'`, the learner's.

## `coursePreview` (existing)

| Attribute | Type | Notes |
|---|---|---|
| `awaitingReviewSince` | ISO string, optional | **New.** Set by every gated `create` (no approved preview: learners see none) or `replace` (learners keep `previousS3Key` when there is an approved version, and none otherwise). Removed by approval or `coursePreview.undoReplacement` |
| `previousDurationSeconds` | number, optional | **New.** As on `contentItem`: the approved preview's duration while a replacement is held, shown on the landing page, the public page and to free-preview viewers |

Removing the preview isn't gated.

## `courseReviewEvent` (existing)

`type` gains `changes_submitted`, `changes_withdrawn`, `changes_approved` and `changes_sent_back`. `message` is required on `changes_sent_back`, 1 to 5,000 characters. Nothing else changes.

## `courseReviewQueueEntry` (existing)

| Attribute | Type | Notes |
|---|---|---|
| `kind` | `'publication' \| 'changes'` | **New**, required. Existing entries are `publication`. Discava hasn't launched (constitution VII), so development data is fixed by hand: the T003 PR's description says to run `reset-local-data` or delete the queue entries |

A course has at most one entry: a published course can't have `submittedForReviewAt`, and a draft or taken-down course can't have `changesSubmittedAt`.

## Derived state

`courseChangeReviewState(course, { waitingCount, latestChangeEvent })` in `helpers/course-review.ts`, a pure function:

```ts
type CourseChangeReviewState =
  | 'none'          // nothing waiting
  | 'unsubmitted'   // something waiting, no changesSubmittedAt
  | 'in_review'     // changesSubmittedAt set
  | 'sent_back';    // something waiting, not submitted, latest change event is changes_sent_back
```

Labels: "Waiting to be submitted", "Waiting for review" and "Changes requested".

`courseChangeSet({ course, curriculum, preview })` returns what approval would change: waiting records shown to a reviewer, held replacements on items shown to a reviewer, the held preview, and the `pendingLanding` fields. A video, new or replacing one, is in it only once `ready` with its automatic captions finished (research R-4). `changeSetLimit(instructorCount, base)` gives the most records it may hold: base 4 for `approveCourseChanges`, 6 for `approveCourse` of a taken-down course (R-4).

## Access patterns

| # | Pattern | Who | How |
|---|---|---|---|
| A1 | A course's waiting changes | instructor-api `course.view`, `submitChanges`; admin-api `course.get`, `approveChanges`; core-api reviewer reads | The course and its curriculum, already read in one `curriculum` collection query, plus the `coursePreview` record by key |
| A2 | The queue with both kinds, oldest first | admin-api `course.list({ state: 'in_review' })`, `queueSummary` | Unchanged query of the queue partition. Each entry's `kind` labels it |
| A3 | The latest change decision for the editor | instructor-api `course.view` | Query `courseReviewEvent` by `courseId` descending, stopping at the first `changes_*` event, as A5 of the admin course review data model |

No scan and no new index.

## Writes per transition

| Transition | `course` | Curriculum and preview | Event | Queue | Notifications |
|---|---|---|---|---|---|
| Submit changes | set `changesSubmittedAt` | none | `changes_submitted` | put `changes` | none |
| Withdraw changes | remove `changesSubmittedAt` | none | `changes_withdrawn` | delete | none |
| Approve changes | copy `pendingLanding` to live (`null` removes the attribute), remove it and `changesSubmittedAt`; conditioned on `changesSubmittedAt` and `updatedAt <= reviewedUpTo` | each record in the change set, conditioned on `updatedAt <= reviewedUpTo` (R-4) | `changes_approved` | delete | `course_review.changes_approved` × instructors |
| Send back changes | remove `changesSubmittedAt` | none | `changes_sent_back` | delete | `course_review.changes_sent_back` × instructors |
| Take down (extended) | also remove `changesSubmittedAt` | none | `taken_down` | delete a `changes` entry if any | as today |
| Approve a taken-down resubmission (extended) | also copy and remove `pendingLanding` | also approve the change set | `approved` | as today | as today |

Every transition also refreshes the instructors' `courseInstructor.courseUpdatedAt`, as today.

## State transitions of a published course's changes

```text
           gated write                 submit                   approve
  none ───────────────▶ unsubmitted ──────────▶ in_review ───────────────▶ none
   ▲                        ▲  │  ▲                 │ │                   (or unsubmitted, when
   │   undo / hide the last │  │  └── withdraw ─────┘ │                    changes were made after
   └────────────────────────┘  │                      │ send back          the reviewer opened it)
                               │                      ▼
                               └──── submit ────── sent_back
```

A takedown moves `in_review` back to `unsubmitted`. An administrator's restore of a taken-down course leaves the changes as they are.

## Invariants

See research R-10. Two new and eight extended. New: `awaiting-review-in-live-course`, `held-replacement-keeps-approved-version`. Extended: `published-at-set`, `video-transcode-state`, `file-item-shape`, `caption-tracks-valid`, `course-preview-shape`, `course-review-queue-matches-course`, `course-review-state-valid`, `course-review-event-actor`.

No new snapshot entity: `courses`, the curriculum, `coursePreviews`, `courseReviewEvents` and `courseReviewQueueEntries` are already in `TableSnapshot`. Their `Pick<...>` types in `invariants/snapshot.ts` gain the new attributes.

## Impact check (constitution IV)

| Shared record | How this feature touches it | Existing checks that cover it | Change |
|---|---|---|---|
| `module`, `lesson`, `contentItem` visibility | A new state, visible but waiting, that learners don't see | `published-at-set`, `course-outline-matches-curriculum`, the progress invariants in `invariants/student-activity.ts`, `free-preview-on-ordinary-lesson` | `published-at-set` extended. The outline and progress checks compute what learners see through `filterEffectivelyVisible`, so they pick up the learner audience. T005 adds a breaking test for each with a waiting record |
| `contentItem` and `coursePreview` media (`s3Key`, `previousS3Key`, `previousDurationSeconds`, `previousFile`, `captionTracks`) | A held replacement keeps two versions after `ready` | `video-transcode-state`, `file-item-shape`, `caption-tracks-valid` and `course-preview-shape` (`invariants/media.ts:374-377`), which assume one played version once `ready` | All four extended for a held replacement, plus the new `held-replacement-keeps-approved-version` |
| `contentItem.studentActivityCount` | Unchanged: learners can't use a waiting record, so nothing increments it before approval | `invariants/student-activity.ts` | None; T005 asserts no learner write reaches a waiting record |
| `course` | Two attributes; new writers through core-table | `published-at-set`, `instructor-course-updated-at`, `course-review-state-valid` | `course-review-state-valid` extended |
| `courseReviewQueueEntry`, `courseReviewEvent` | A `kind`; four event types | `course-review-queue-matches-course`, `course-review-event-actor` | Both extended |
| `notification` | Two types | `notification-types.test.ts`, notification invariants | Registry test extended |
| `courseOutline`, transcript and course search documents | Rebuilt from what learners see | `course-outline-matches-curriculum`; reindex tooling | Handlers' change tests extended (R-8) |
| `enrolment`, `order`, `itemCompletion`, `quizSummary` | Read only, through learner reads that skip waiting records | Existing invariants | None |
