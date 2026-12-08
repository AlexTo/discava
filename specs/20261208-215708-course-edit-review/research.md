# Research: Review of Changes to a Published Course

Decisions behind [plan.md](./plan.md). File references are to `main` at `a8b6b2d5`. Paths start from their package: `core-table/` is `packages/databases/core-table/`, `core-api/`, `instructor-api/` and `admin-api/` are under `packages/apis/`, `events/` is `packages/events/`, and `common/server-utils/` is `packages/common/server-utils/`. A bare `procedures/` or `helpers/` path is in the API the row names.

## R-1: Which writes are gated, and on which courses

**Decision**: a write is *gated* when review is required, the course's `status` is `published`, or it is `archived` with a `takedown` (a taken-down course, which enrolled learners still read). A gated write puts its change beside the approved version instead of over it. The gated writes are:

| Change | Procedure today | Where it is held (R-2) |
|---|---|---|
| Title, description | instructor-api `course.update` (`procedures/course.ts:122`, a plain patch in any status) | `course.pendingLanding` |
| What learners will learn, requirements | `course.updateLanding` through `courseLandingWrites` (`core-table/src/helpers/course-landing.ts:50`) | `course.pendingLanding` |
| Image | `course.updateImage` (`procedures/course-image.ts:48`), which detaches the previous object at once (`:95-97`) | `course.pendingLanding.imageKey`; the approved object is kept |
| Preview video, new or replaced | `coursePreview.create` and `replace` (`procedures/course-preview.ts:185, 239`) | `coursePreview.awaitingReviewSince`, with `previousS3Key` and `previousDurationSeconds` kept when there is an approved version |
| A module, lesson or content item shown for the first time | `module.publish` (`module.ts:276-412`), `lesson.publish` (`lesson.ts:320-395`), `contentItem.publish` (`content-item-shared.ts:160-187`) | `awaitingReviewSince` on each record, no `publishedAt` |
| A content item's replacement video | `contentItem.updateVideo` through `patchReplacement` (`instructor-api/src/helpers/video-replacement.ts:153-210`) | `contentItem.replacementAwaitingReviewSince`, with `previousS3Key` and `previousDurationSeconds` kept when there is an approved version |
| A content item's replacement file | `contentItem.updateFile` (`content-item-file.ts:245`), which replaces `s3Key` in place (`:283-287`) | `contentItem.replacementAwaitingReviewSince` and a new `previousFile` |

Everything else stays as it is (spec FR-002). That includes `course.updateCatalogue`, `setPrice`, `setCertificates`, `setFirstLessonPrompt`, `updateCaptionLanguages`, the text, quiz, video-question and assignment updates, reorder, hide, archive, restore, and removing the preview video.

**Rationale**:
- A taken-down course is gated too. research.md R-3 of the admin course review spec made it editable, and its enrolled learners read it. Without the gate, a taken-down course would be a way round review: take-down, edit, have an administrator restore it.
- A draft course isn't gated. Its first approval covers everything (spec, "A first publication").
- An archived (not taken-down) course is read-only, so nothing in it can be written.
- The setting is read where the write happens, in instructor-api, through `readCourseReviewSettings` (`common/server-utils/src/course-review-settings.ts:27`), as `course.publish` does (`instructor-api/src/procedures/course.ts:236`). The decision itself, `isGatedWrite(course, settings)`, is in core-table (R-13), because events and admin-api apply the same rules.

**Alternatives considered**:
- Gating text bodies, titles and quizzes too. Rejected: it would make every typo fix wait, and quiz corrections already have their own rules for learners mid-attempt (`design/quizzes`). Takedown stays the control (spec Assumptions).
- Gating the catalogue details. Rejected: they choose where a course is listed, not what a learner reads or buys.

## R-2: How a waiting change is held

**Decision**: every waiting change is held on the record it changes, beside the approved value, and learners' reads ignore it. There is no copy of the course.

- **New curriculum records.** Publishing in a gated course sets `visibility: 'visible'` and `awaitingReviewSince` instead of `publishedAt`. `isShown` (`core-table/src/helpers/curriculum.ts:18`) gains an audience: for `'learner'` (the default) a record with `awaitingReviewSince` isn't shown; for `'reviewer'` and `'instructor'` it is. Approval removes `awaitingReviewSince` and sets `publishedAt`, so `publishedAt` keeps meaning "first visible to learners" (`design/live-course-editing` "Data model"). A record that already has `awaitingReviewSince` stays waiting when it is published again, whatever the setting. Publish's `firstPublishedAt` (`instructor-api/src/procedures/module.ts:357`, `lesson.ts:367`, `content-item-shared.ts:183`) never sets `publishedAt` on it, or it would break `published-at-set` and stay hidden for good.
- **Replacement video** (content item or course preview). `patchReplacement` records `replacementAwaitingReviewSince` (content item) when the write is gated and the item has been approved: it has a `publishedAt` and no `awaitingReviewSince`. Every gated `create` or `replace` of the preview records its `awaitingReviewSince`. Whether learners have a playable approved version doesn't matter. Publishing doesn't require ready media (`instructor-api/src/procedures/content-item-shared.ts:160-187`), and `previousS3Key` is only set from a `ready` item (`instructor-api/src/helpers/video-replacement.ts:185-186`). So an approved item whose first transcode failed, or is still pending, would otherwise take an upload that reaches learners on `COMPLETE` without review (spec FR-001). Held with no approved version, learners have nothing to play until approval, as they have nothing today.
  - **The approved duration.** A replacement overwrites `durationSeconds` twice: on upload (`video-replacement.ts:187`) and on `COMPLETE` (`events/src/media/transcode-outcome.ts:315-325`). So the hold copies the approved value to a new `previousDurationSeconds` on `contentItem` and `coursePreview` when it starts, beside `previousS3Key`, and only when there is an approved version. Learners' readers take it while a replacement is held: `asStudentContentItem`, the free preview (`core-api/src/helpers/free-preview.ts:74`), and the landing page's `preview.durationSeconds` (`core-api/src/procedures/course.ts:262-263`), which the page renderer shows (`core-api/src/page-renderer/render-course.ts:254`). They go through one helper, `learnerDurationSeconds(item, audience)` in `common/server-utils/src/media-keys.ts`. Approval removes `previousDurationSeconds`, and undo puts it back as `durationSeconds`.
  - The transcode completion (`events/src/media/transcode-outcome.ts:215`) then *holds*: it marks the item `ready` with the new `s3Key`, but keeps `previousS3Key`, doesn't call `retirePreviousVersion`, and keeps the previous version's caption tracks beside the new ones (tracks already carry their version's `nonce`, `core-table/src/helpers/caption-tracks.ts:19-20`). `playableManifest` (`common/server-utils/src/media-keys.ts:21-26`) gains the audience: a learner gets `previousS3Key` while a replacement is held.
  - `asStudentContentItem` (`core-api/src/helpers/playback.ts:31-48`) returns a `ready` record unchanged, and a held item *is* `ready`. So it gains the audience too: for a learner it substitutes the approved version's `s3Key` and `previousDurationSeconds` (or `playable: false` when the hold has no approved version), or `previousFile`'s `fileName`, `fileSize` and `mimeType`. Otherwise learner `course.view` would show details of the unapproved version (`core-api/src/schema/course.ts:100, 121-122`).
  - Two versions' tracks on one item would hit `MAX_CAPTION_TRACKS = 10`, which `applyAdd` counts over the whole list (`core-table/src/helpers/caption-tracks.ts:15, 103, 155-165`). The cap becomes per version (by `nonce`), as `planCaptionTranslations` already counts room.
  - While a replacement is held, caption edits and caption-language translations apply to the replacement, the current `s3Key` (`captionWriteCondition`, `STALE_VERSION`, `caption-tracks.ts:229-231`). The approved version's captions stay as they were until the decision (spec edge case).
  - Undoing a replacement that is still processing removes `submissionNonce`, `mediaConvertJobId` and the transcode-pending attributes, conditioned on the nonce it read, so a late `COMPLETE` (guarded only by `ownsSubmission`, `transcode-outcome.ts:339`) finds no submission and does nothing. The orphaned output is scheduled for cleanup.
- **Replacement file.** A file item gains `previousFile` (`s3Key`, `submissionNonce`, `fileName`, `fileSize`, `mimeType`), set when a gated replacement is saved. The nonce lets undo restore an item that `file-item-shape` accepts (`core-table/src/helpers/invariants/media.ts:268-285`) and lets approval schedule the cleanup keyed by it (`instructor-api/src/procedures/content-item-file.ts:319-327`). A permanent delete (`instructor-api/src/helpers/hard-delete.ts`) removes both versions' objects. The replaced folder's cleanup is not scheduled until the change is decided. A learner's `fileUrl` (`core-api/src/procedures/content-item.ts:215-258`) signs `previousFile.s3Key` while it is set.
- **Landing page.** `course.pendingLanding` holds proposed values of `title`, `description`, `imageKey`, `learningOutcomes` and `requirements`, with `since`. A proposed removal (`course.update` removing the description, `course.ts:134-138`; `updateImage(null)`, `course-image.ts:80-81`) is held as `null`. A pending image is stored as images are today, in the public media bucket (`course-image.ts:75`), so its unguessable URL works before approval. That is accepted: nothing links to it until approval. Learners, the page renderer (`core-api/src/page-renderer/render-course.ts:104-156`) and search indexing (`events/src/search/search-indexing.ts:86-108`) read only the live attributes, so they need no change.

**Rationale**:
- `isShown` and `filterEffectivelyVisible` are the one rule every learner read, learner write, progress calculation, course outline and free preview goes through (`design/live-course-editing` "Effective visibility"; about 32 call sites in core-api, plus `progress.ts`, `course-outline.ts`, `certificate-criteria.ts` and `analytics-reads.ts` in core-table). Adding the flag there keeps a waiting record out of every learner path at once, and keeps what learners see and what their progress counts in step.
- The video pipeline already keeps a previous version playable while a replacement transcodes (`asStudentContentItem`, `core-api/src/helpers/playback.ts:31-48`). Holding extends "until ready" to "until approved".
- A flag that only approval clears can't be bypassed by hiding and showing. A record hidden while waiting keeps `awaitingReviewSince`, so showing it again leaves it waiting (spec FR-004), whatever was approved in between.

**Alternatives considered**:
- **An approval cutoff on the course**: show a record only if `publishedAt` is before the course's last approval. That makes approval one write, but it can be bypassed. Publish a lesson under an approved module, hide the module, have something else approved (the reviewer never saw the lesson), then show the module again: the lesson's `publishedAt` is before the cutoff, so it shows. Rejected.
- **A shadow copy of the changed records**: every reader would choose between two copies. Rejected for the cost to every learner reader and the stream features.
- **Reusing `publishedAt` without a flag** (visible with no `publishedAt` means waiting): the existing invariant `published-at-set` and several readers treat that as an error. An explicit flag says what it means.

## R-3: The submission, and how it sits beside first-publication review

**Decision**:
- The course keeps `status: 'published'` while its changes wait, and `courseReviewState` (`core-table/src/helpers/course-review.ts:61-71`) is unchanged.
- A new course attribute `changesSubmittedAt` marks a submission of changes, and a new pure function `courseChangeReviewState(course, waiting)` gives the editor's state:
  - `none`: nothing waiting;
  - `unsubmitted`: changes are waiting and not submitted;
  - `in_review`: `changesSubmittedAt` is set;
  - `sent_back`: not submitted, and the latest change event is `changes_sent_back`.
- The queue entry (`entities/course-review-queue-entry.ts`) gains `kind: 'publication' | 'changes'`, in the same partition and sort order, so the queue stays one query (admin course review R-3).
- Four new `courseReviewEvent` types: `changes_submitted`, `changes_withdrawn`, `changes_approved` and `changes_sent_back` (`entities/course-review-event.ts:8-16`).
- A takedown of a course with a submission of changes removes `changesSubmittedAt` and the queue entry in the same transaction and records the takedown only. The changes stay waiting (spec edge case).

**Rationale**:
- About 40 checks read `status` (admin course review R-1). A published course with waiting changes must stay `published` for all of them, so the submission is its own attribute, as `submittedForReviewAt` is.
- Separate event types keep `course-published-has-approval` reading only first-publication events.
- One queue with a `kind` keeps the admin home's count (`course.queueSummary`, admin-api `procedures/course.ts:250`) right without a second query.

**Alternatives considered**: reusing `submittedForReviewAt` on a published course. Rejected: `courseReviewState` would report `in_review` for a live course, and `course-review-state-valid` (`invariants/course-review.ts:67`) would need to stop meaning "waiting means not live".

## R-4: Approval as one transaction, and its size limit

**Decision**: `approveCourseChanges` in `core-table/src/helpers/course-review.ts` reads the course, its curriculum and its preview. It then computes the change set: waiting records shown to a reviewer, held replacements on items shown to a reviewer, the pending landing page, and a held preview. It writes, in one transaction:
- each waiting record: remove `awaitingReviewSince`, set `publishedAt`;
- each held replacement: remove the flag and `previousS3Key` and `previousDurationSeconds`, or `previousFile`, drop the other version's caption tracks, add 1 to `captionTracksRev`;
- the course: copy `pendingLanding` to the live attributes, remove `pendingLanding` and `changesSubmittedAt`;
- the event, the queue entry delete, one notification per instructor and the `courseInstructor` refreshes, through the existing `transition()` loop (`course-review.ts:463-509`).

Every record write, the course's included, is conditioned on its `updatedAt` being no later than the `reviewedUpTo` the administrator sends (#1733, admin-api `ApproveCourseInputSchema`). The course is also conditioned on the `changesSubmittedAt` it read. `transition()` maps any failure of the course's condition to `already_decided` (`course-review.ts:497-499`). For this transition it re-reads the course on that failure: if `changesSubmittedAt` is unchanged, the outcome is `content_changed` (the course was edited after `reviewedUpTo`, a landing change for example). Otherwise it is `already_decided`.

`refuseUnseenChanges` (admin-api `procedures/course.ts:353-385`) returns early unless the course is `in_review` (`:361`), and a published course with submitted changes is `published`. It is extended to run when `changesSubmittedAt` is set too, so the administrator gets the message naming what changed. The transaction's conditions are what make it hold under a race.

Caption processing stamps an item's `updatedAt` minutes after a video is ready (`entities/content-item.ts:284-289`, `watch: '*'`). So a new video item or a replacement joins the change set only once it is `ready` **and** its automatic captions are finished (`captionsStatus` isn't `pending`). A caption translation landing after the administrator opened the course still refuses the approval. The administrator reloads, as for a first publication.

After the commit, best effort as today:
- retire each replaced video version (`retirePreviousVersion`, `transcode-outcome.ts:129-162`);
- schedule cleanup of each replaced file folder (`scheduleTranscodeCleanup`, as `content-item-file.ts:319-328`);
- detach the replaced image (as `course-image.ts:95-97`).

**The limit**: at most `MAX_TRANSACTION_ITEMS` (100, `instructor-api/src/helpers/ancestor-writes.ts:268`, moved to core-table so both APIs share it). That is a fixed base, plus 3 per instructor (the notification and its state from `notificationWrites`, `core-table/src/helpers/notification.ts:142-221`, and the `courseInstructor` row), plus one per changed record. A caption-track drop is part of its item's patch, so it costs nothing extra. `changeSetLimit(instructorCount, base)` returns what is left:
- `approveCourseChanges`: base 4 (the course, the event, the queue entry and the preview). With 5 instructors, 81 changes.
- `approveCourse` of a taken-down course's resubmission: base 6, because `publishCourseWrites` already adds the course and three witness checks (`course-review.ts:116-118`). With 5 instructors, 79.

Submission checks the size (spec FR-016): `submitCourseChanges`, and `submitCourseForReview` for a taken-down course with waiting changes. Approval checks it again, because changes made after submission count once the administrator has seen them. When a taken-down course is approved, the witness `findVisibleWitness` (`course-review.ts:93`) is picked from the reviewer audience, so a course whose only content is waiting can still be approved.

The `changes_approved` notification is built with `pendingLanding.title ?? title`, so it names the course as learners will now see it (`notifications()` reads the course at `course-review.ts:573`, before the copy).

**Rationale**: the spec wants a submission's changes to reach learners at once. Splitting an approval across transactions would show learners a lesson without some of its items. The limit is the one instructors already meet when publishing a large module (`design/live-course-editing` "Limits").

**Alternatives considered**:
- Approval in several transactions, resumable. Rejected for the partial state learners would see.
- Leaving waiting records in place and switching a course-level "approved version". Rejected in R-2.

## R-5: Submitting, withdrawing, sending back and undoing

**Decision**: these join the existing transitions in `helpers/course-review.ts`:
- `submitCourseChanges`: the course is published, no submission is waiting, the change set isn't empty and is within the limit;
- `withdrawCourseChanges`;
- `sendBackCourseChanges`, with a message of 1 to 5,000 characters (`COURSE_REVIEW_MESSAGE_MAX`).

They write the course, the event and the queue entry, plus the notifications for a decision. Submit and withdraw are allowed whatever the setting, so changes left waiting when review is switched off can still be decided (spec FR-020).

Undoing is a curriculum or course write in instructor-api, not a review transition:
- `course.undoLandingChange({ fields })` removes fields from `pendingLanding`, and detaches a pending image;
- `contentItem.undoReplacement` puts `previousS3Key` and `previousDurationSeconds`, or `previousFile`, back as the current version, and retires the unapproved one. A hold with no approved version goes back to the item as it was before the upload: no playable version;
- `coursePreview.undoReplacement` does the same for the preview.

New content is undone with today's hide, archive and delete. A waiting record has no student activity, so the delete rules let it go.

**Rationale**: the same transition shape, conditions and outcomes as first-publication review, so the admin-api and portal code reuse their mapping (`refuse`, admin-api `procedures/course.ts:323`).

## R-6: What the reviewer sees

**Decision**:
- core-api's `requireLearnerOrReviewer` (`helpers/course-access.ts:28-48`) already makes a non-enrolled administrator a reviewer of a published course. Reads made as a reviewer pass `audience: 'reviewer'` to `filterEffectivelyVisible`, so waiting records are included.
- `course.view` marks each record `change: 'new'` and each item `change: 'replaced'`.
- `course.reviewLanding` (`core-api/src/procedures/course.ts:303`) returns `proposed` beside the live values when `pendingLanding` is set, and the preview's held version.
- `contentItem.videoUrl`, `fileUrl` and the preview's URL take `version: 'current' | 'approved'` for a reviewer, so both can be played (spec FR-011).
- An administrator enrolled in the course is a learner to core-api, so they can't see waiting changes. admin-api's `approveChanges` and `sendBackChanges` refuse with `enrolled_in_course`, and the review screen says so (spec FR-015). "Enrolled" means what `requireLearnerOrReviewer` means by it: an enrolment that isn't dropped (`course-access.ts:36-44`). An administrator with a dropped enrolment is a reviewer and may decide.
- Any administrator who isn't enrolled sees a published course's waiting changes in reviewer mode, submitted or not. That is accepted: administrators can already read every non-draft course.

**Rationale**: the reviewer sees the course in the learner's own player, as for a first publication (admin course review R-5). Sorting by enrolment, not by a flag the caller passes, keeps a learner from asking to see waiting content.

## R-7: Instructor editor

**Decision**: instructor-api `course.view` (`helpers/course-view.ts`) returns:
- `awaitingReviewSince` on records, and `replacementAwaitingReviewSince` on items;
- `pendingLanding` and the preview's held state;
- `changeReview: { state, submittedAt?, feedback? }`, the latest feedback being read from the events as A5 of the admin course review data model does.

`courseReviewHistory` (`procedures/course-review.ts:105`) returns the new event types. The editor:
- marks each waiting record and replacement "Waiting for review";
- shows proposed landing values with "Undo change";
- shows a bar with the state, "Submit changes for review" or "Withdraw from review", and the feedback when sent back.

## R-8: Stream features

**Decision**:
- **Progress recalculation.** `changesWhatStudentsSee` (`events/src/progress/progress-recalculation.ts:53-63`) also compares `awaitingReviewSince`, so approval recalculates enrolled learners' progress (spec FR-012). Publishing a waiting record changes `visibility` and so still triggers a recalculation, which finds nothing new for learners; that costs a recalculation, not a wrong result.
- **Course outline.** The change test (`core-table/src/helpers/course-outline-stream.ts:87-91`) adds `awaitingReviewSince`, and the outline builder uses the learner audience.
- **Transcript indexing.** `transcript-actions.ts:39-48` adds `awaitingReviewSince` and `replacementAwaitingReviewSince` to the watched attributes. `shownOf` (`:84, 93-99`) treats a record with `awaitingReviewSince` as not shown, so approving a waiting lesson or module emits the parent action that indexes the items under it. `transcript-sync.ts` indexes the learner's playable version, so a held replacement's transcript isn't searchable until approval.
- The course outline's `isShownImage` (`course-outline-stream.ts:58`) treats `awaitingReviewSince` the same way.
- **Search indexing.** It reads the course's live attributes, so it needs no change. A `pendingLanding` write re-indexes the same values.

No registration in `STREAM_FEATURES` (`core-table/src/helpers/stream-features.ts:79`) changes: the filters already pass `course`, `coursePreview` and curriculum `MODIFY` records. Only the handlers' "did it change" tests do.

## R-9: Notifications

**Decision**: two types in `core-table/src/helpers/notification-types.ts`, beside the four `course_review.*` ones (`:168-205`):
- `course_review.changes_approved`;
- `course_review.changes_sent_back`, with `message`.

Both are `default-on` email, link to `/my-courses/<courseId>` and have their own preference (spec FR-017). Submit and withdraw send none, as for a first publication.

## R-10: Invariants

**Decision**: in `core-table/src/helpers/invariants/`:

| Check | File | New or extended | Rule |
|---|---|---|---|
| `published-at-set` | `curriculum.ts:51` | Extended | A visible record has `publishedAt` **or** `awaitingReviewSince`. A record with `awaitingReviewSince` has no `publishedAt` |
| `awaiting-review-in-live-course` | `course-review.ts` | New | `awaitingReviewSince`, `replacementAwaitingReviewSince`, a preview's `awaitingReviewSince` and `pendingLanding` exist only on a course that has a `publishedAt` (never in a draft) |
| `held-replacement-keeps-approved-version` | `media.ts` | New | `replacementAwaitingReviewSince` only on an item with a `publishedAt` and no `awaitingReviewSince`. A held video or preview has `previousS3Key` exactly when it has `previousDurationSeconds`, and `previousS3Key` isn't the held `s3Key`. A held file's `previousFile`, when present, has every field. `previousDurationSeconds` exists only while a replacement is held. A hold with no approved version (none of these attributes) is valid |
| `video-transcode-state`, `course-preview-shape`, `file-item-shape` | `media.ts:374-377` | Extended | A `ready` video or preview keeps `previousS3Key` only while its replacement is held; `previousFile` only with `replacementAwaitingReviewSince`, under the item's folder |
| `caption-tracks-valid` | `media.ts:376` (played version at `:218, 226`) | Extended | While a replacement is held, learners play `previousS3Key`, and tracks of exactly two versions are allowed: the played one and the held one. Otherwise as today: one version, the swap drops the others |
| `course-review-queue-matches-course` | `course-review.ts:15` | Extended | A `changes` entry exists exactly when the course has `changesSubmittedAt`, with `submittedAt` equal to it; a `publication` entry as today |
| `course-review-state-valid` | `course-review.ts:67` | Extended | `changesSubmittedAt` only on a `published` course with no `submittedForReviewAt` and no `takedown` |
| `course-review-event-actor` | `course-review.ts:168` | Extended | Covers the four new event types |

Each gets a test that breaks it.

As defence in depth, the learner-write conditions in core-table (`helpers/student-activity.ts:68, 84, 91` and `helpers/discussion.ts:207, 214`, which check only visible and not archived) add `notExists(awaitingReviewSince)`. core-api's `isShown` checks already refuse learner writes to a waiting record, but `studentActivityCount` staying 0 on it shouldn't depend on those checks alone. The e2e suite runs all of them after every scenario, so SC-001's "0 changes reach learners without approval" is checked structurally there. The e2e scenario checks it as behaviour.

## R-11: Review switched off

**Decision**: with `courseReview.required` false, R-1's writes aren't gated: publish sets `publishedAt`, landing writes go to the live attributes, and replacements swap as today. Records, replacements and landing values already waiting keep waiting, and can be submitted, decided or undone (spec FR-020). instructor-api's editor offers "Submit changes for review" whenever something is waiting, whatever the setting.

## R-12: Generators

**Decision**: no generator applies. The feature adds attributes to existing entities and procedures to existing routers, as the admin course review spec's R-13 found. T001 confirms it with the `nx-plugin-for-aws` MCP server.

## R-13: Shared core-table helpers for the hold rules

**Decision**: the rules for holding and releasing a change span four writers: instructor-api's publish, replace and undo; events' `applyTranscodeOutcome`; and core-table's approval. They go in core-table, as constitution IV requires for a rule another writer depends on:
- `helpers/course-review-gate.ts`: `isGatedWrite(course, settings)`;
- `helpers/curriculum-publish.ts`: `publishFields(existing, gated)`, the fields publishing writes (`visibility`, then `publishedAt` or `awaitingReviewSince`), used by `module.publish`, `lesson.publish` and `contentItem.publish`;
- `helpers/media-hold.ts`: `holdReplacementWrites`, `undoReplacementWrites` and `releaseReplacementWrites`, for content item videos and files and the course preview, used by instructor-api, events and approval;
- `helpers/course-landing-change.ts`: `pendingLandingWrites`.

`entity-writers.json` is regenerated in each task that moves a write.

