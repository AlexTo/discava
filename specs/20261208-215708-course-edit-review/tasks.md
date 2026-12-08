---

description: "Task list for review of changes to a published course"
---

# Tasks: Review of Changes to a Published Course

**Input**: Design documents from `/specs/20261208-215708-course-edit-review/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: The Discava constitution (principle IV) requires them, so they are included:
- unit tests for the audience rule, the change set and its limit, every transition and its races, every gated write and undo, the held transcode, and the portals;
- two new invariants and eight extended, each with breaking tests;
- a new `packages/e2e` scenario and a concurrency test.

Write each task's tests first and see them fail. Never weaken an existing test to make it pass. Three tasks change behaviour that existing tests pin, and each names the change:
- T011 makes `module.publish`, `lesson.publish` and `contentItem.publish` leave records waiting in a gated course. Existing tests that publish in a published course set review off or expect the waiting state.
- T022 makes the transcode completion hold a gated replacement instead of swapping it.
- T023 keeps the replaced file until a decision instead of scheduling its cleanup at once.

**Who runs what**: an automated agent implements these tasks without `pnpm dev` or Docker. It runs unit and component tests, lint, typecheck, `build` and `synth` locally.
- Whenever a task changes which code writes the core table, it also runs `pnpm nx run @discava/tooling-agent:entity-writers` and commits the regenerated `packages/databases/core-table/entity-writers.json`, or the `Invariant coverage` PR check fails.
- The e2e scenarios and concurrency test are written by the agent but run on PR CI (`pr-checks.yml`'s `E2E tests` job).
- Tasks marked **(human)** need a running local stack, a deployed stage or people. A reviewer does them before merge.

**Organization**: Seven phases.
- Phases 1 to 3 are one agent PR, because the issue tooling groups everything up to the first user-story phase. It is the MVP: new content in a published course reaches learners only through an administrator's approval.
- Phases 4 to 7 are one PR each, merged in order. Each leaves `main` green and working.
- Story labels:
  - US1: new content reaches learners only after approval (P1);
  - US2: a changed landing page or a replaced video or file waits for approval (P1);
  - US3: send back, fix or withdraw (P1);
  - US4: a deployment without review (P3).
- Paths are relative to the repository root. Every PR says "Part of #1723", and only the last one closes it.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: which user story the task serves (US1 to US4)
- **(human)**: needs a running local stack, a deployed stage or people; not done by the agent

---

## Phase 1: Setup

**Goal**: confirm that no generator applies.

- [ ] T001 Confirm with the `nx-plugin-for-aws` MCP server (`list-generators`, `generator-guide`) that no generator creates what this feature adds (attributes on existing core-table entities, procedures in existing APIs, portal components), as research R-12 expects, and record that in the PR description (constitution II).

---

## Phase 2: Foundational: waiting changes in core-table

**Goal**: core-table can hold waiting changes, keeps them from every learner path, and runs the change-review transitions in one transaction. No API writes a waiting change yet.

- [ ] T002 Test first, then add the attributes per data-model.md:
  - `pendingLanding` (map: `since`, optional `title`, `description`, `imageKey`, `learningOutcomes`, `requirements`) and `changesSubmittedAt` on `packages/databases/core-table/src/entities/course.ts`;
  - `awaitingReviewSince` on `entities/module.ts`, `lesson.ts` and `content-item.ts`;
  - `replacementAwaitingReviewSince` and `previousFile` (`{ s3Key, fileName, fileSize, mimeType }`) on `content-item.ts`;
  - `awaitingReviewSince` on `entities/course-preview.ts`;
  - `kind: 'publication' | 'changes'` (required) on `entities/course-review-queue-entry.ts`, set to `'publication'` by every existing writer in `helpers/course-review.ts`;
  - `changes_submitted`, `changes_withdrawn`, `changes_approved` and `changes_sent_back` in `COURSE_REVIEW_EVENT_TYPES` (`entities/course-review-event.ts`).
  Add the new attributes to the `Pick<...>` types in `helpers/invariants/snapshot.ts`. Tests: the attributes round-trip; queue entries of both kinds come back oldest first in one query. The PR description says to run `reset-local-data` or delete local queue entries (data-model.md, constitution VII).
- [ ] T003 Test first, then give `isShown`, `filterEffectivelyVisible` and `isOpenFreePreview` in `packages/databases/core-table/src/helpers/curriculum.ts` an `audience: 'learner' | 'reviewer' | 'instructor'`, defaulting to `'learner'`, which leaves out a record with `awaitingReviewSince` (data-model.md "Who learners see"). Tests:
  - each audience against a waiting record, a waiting record under a visible parent, and a visible record under a waiting parent;
  - `helpers/progress.ts`, `helpers/course-outline.ts` and `helpers/certificate-criteria.ts` leave out a waiting item (progress percent, outline, criteria count unchanged by it);
  - a waiting lesson marked as a free preview isn't open.
  Also add `notExists(awaitingReviewSince)` to the learner-write conditions in `helpers/student-activity.ts` (`:68, 84, 91`) and `helpers/discussion.ts` (`:207, 214`), with a test that a learner write to a waiting record is cancelled (research R-10).
- [ ] T004 [P] Test first, then give `playableManifest` and `playableVersion` in `packages/common/server-utils/src/media-keys.ts` an `audience` (default `'learner'`): a learner gets `previousS3Key` while `replacementAwaitingReviewSince` (or, for a preview, `awaitingReviewSince` with a `previousS3Key`) is set. Add `playableFile(item, audience)`: `previousFile` for a learner while it is set. Add `learnerDurationSeconds(item, audience)`: `previousDurationSeconds` for a learner while a replacement is held. Tests for each audience, held and not held, held with no approved version (a learner gets nothing playable), and a `version: 'approved'` request from a reviewer.
- [ ] T005 Test first, then extend `published-at-set` in `packages/databases/core-table/src/helpers/invariants/curriculum.ts` (a visible record has `publishedAt` or `awaitingReviewSince`; a record with `awaitingReviewSince` has no `publishedAt`), and add `awaiting-review-in-live-course` to `helpers/invariants/course-review.ts` (the new waiting attributes and `pendingLanding` only on a course with a `publishedAt`). Breaking tests in `curriculum.test.ts` and `course-review.test.ts` for each rule. Also add a test to the existing progress and `course-outline-matches-curriculum` checks' tests with a waiting record, showing that they hold because they read through the learner audience (data-model.md "Impact check").
- [ ] T006 Test first, then add to `packages/databases/core-table/src/helpers/course-review.ts`:
  - `courseChangeSet({ course, curriculum, preview })`: waiting records shown under the `'reviewer'` audience, held replacements on items so shown, a held preview, and the `pendingLanding` fields;
  - `changeSetLimit(instructorCount, base)` = 100 − `base` − 3 × `instructorCount`, base 4 for `approveCourseChanges` and 6 for `approveCourse` of a taken-down course (research R-4), with `MAX_TRANSACTION_ITEMS` moved from `packages/apis/instructor-api/src/helpers/ancestor-writes.ts:268` to core-table and imported back;
  - `isGatedWrite(course, settings)` in a new `helpers/course-review-gate.ts`, and `publishFields(existing, gated)` in a new `helpers/curriculum-publish.ts`: a record with `awaitingReviewSince` keeps it and gets no `publishedAt`, whatever `gated` is (research R-2, R-13);
  - `courseChangeReviewState(course, { waitingCount, latestChangeEvent })` per data-model.md "Derived state".
  Tests: a waiting record under a hidden parent isn't in the set; a hidden waiting record isn't; a video, new or replacing one, that is processing or whose automatic captions are pending isn't (spec FR-006, research R-4); every state of `courseChangeReviewState`; `publishFields` for each combination of `publishedAt`, `awaitingReviewSince` and `gated`.
- [ ] T007 [P] Test first, then add `course_review.changes_approved` and `course_review.changes_sent_back` (with `message`) to `packages/databases/core-table/src/helpers/notification-types.ts` per research R-9: `default-on` email with their own preference, linking to `/my-courses/<courseId>`, the message as plain text. Extend `notification-types.test.ts`: the built title, body and link of each; a message with `<b>` and a URL comes through unchanged as text.
- [ ] T008 Test first, then add the change transitions to `helpers/course-review.ts` per research R-3 to R-5 and data-model.md "Writes per transition", through the existing `transition()` loop:
  - `submitCourseChanges`, `withdrawCourseChanges`, `approveCourseChanges({ reviewedUpTo })` and `sendBackCourseChanges` (message 1 to 5,000 characters, `COURSE_REVIEW_MESSAGE_MAX`);
  - new outcomes `no_changes`, `too_many_changes` and `enrolled_in_course`, beside the existing ones;
  - `approveCourseChanges` conditions the course on `changesSubmittedAt` and `updatedAt <= reviewedUpTo`, and on a failure of the course's condition re-reads it to tell `content_changed` (submission unchanged) from `already_decided`. It writes each record of the change set conditioned on `updatedAt <= reviewedUpTo` (a failed condition is `content_changed`), removes `awaitingReviewSince` and sets `publishedAt`; for held replacements removes the flag and `previousS3Key` or `previousFile`, drops the other version's caption tracks and adds 1 to `captionTracksRev`; copies `pendingLanding` to the live attributes (`null` removes one). The `changes_approved` notification uses `pendingLanding.title ?? title`. It returns what the caller must retire or detach after the commit;
  - extend `takeDownCourse` to remove `changesSubmittedAt` and a `changes` queue entry, and `approveCourse` (a taken-down course's resubmission) to approve the change set too (spec FR-021), with the limit at base 6 checked in `submitCourseForReview` and `approveCourse`, and the publish witness (`findVisibleWitness`) picked under the reviewer audience.
  Tests:
  - each transition from each allowed state, and refusal from every other;
  - an administrator who teaches the course, or is enrolled in it, is refused;
  - two decisions on one submission: the second gets `already_decided`, with one event and one set of notifications;
  - a record changed after `reviewedUpTo` cancels the approval with nothing written, and so does a landing change made after it (`content_changed`, not `already_decided`);
  - a taken-down course whose only content is waiting can be approved; one over the base-6 limit is refused at submit;
  - a change set over the limit is refused at submit and at approval;
  - an administrator's `restoreTakenDownCourse` leaves waiting changes waiting (FR-021);
  - after approval the progress and outline checks see the new records.
- [ ] T009 Test first, then extend `course-review-queue-matches-course`, `course-review-state-valid` and `course-review-event-actor` in `packages/databases/core-table/src/helpers/invariants/course-review.ts` per research R-10 (`kind`, `changesSubmittedAt` only on a `published` course with no `submittedForReviewAt` or `takedown`, the four event types). A breaking test for each extension.
- [ ] T010 Test first, then extend the stream handlers' change tests per research R-8: `changesWhatStudentsSee` in `packages/events/src/progress/progress-recalculation.ts` and the change test in `packages/databases/core-table/src/helpers/course-outline-stream.ts` compare `awaitingReviewSince`; `packages/events/src/search/transcript-actions.ts` adds `awaitingReviewSince` and `replacementAwaitingReviewSince` to its watched attributes, and its `shownOf`, like the outline's `isShownImage`, treats `awaitingReviewSince` as not shown. Tests: an approval's record change triggers a recalculation and an outline rebuild; a waiting item's transcript isn't indexed; approving a waiting lesson indexes the items under it.

---

## Phase 3: User Story 1 - New content in a published course reaches learners only after approval (Priority: P1) 🎯 MVP

**Goal**: with review required, a module, lesson or content item published for the first time in a published or taken-down course waits. The instructor submits it, and an administrator approves it in reviewer mode.

**Independent Test**: spec User Story 1 "Independent Test".

- [ ] T011 [US1] Test first, then gate the publish procedures per contracts/instructor-api-course-changes.md: use `isGatedWrite` and `publishFields` (T006) in `publishModule` (`procedures/module.ts`), `publishLesson` (`procedures/lesson.ts`) and `publishContentItem` (`procedures/content-item-shared.ts`) in place of `firstPublishedAt`, to write `awaitingReviewSince` instead of `publishedAt` on the same records. A record with a `publishedAt` is published as today. Tests: each procedure gated and not gated; a waiting record hidden and published again stays waiting (FR-004), with review on and with review off; the 100-item limit unchanged. Existing tests that publish in a published course with review on are updated to expect the waiting state, and the PR description names this change.
- [ ] T012 [US1] Test first, then add `course.submitChanges` and `course.withdrawChanges` to `packages/apis/instructor-api/src/procedures/course-review.ts` and the router, and extend `course.view` (`helpers/course-view.ts`) with `awaitingReviewSince` per record and `changeReview` (`state`, `waitingCount`, `limit`, `submittedAt`), and `course.archive` with the "Withdraw the changes from review before archiving the course" refusal, per contracts/instructor-api-course-changes.md. `course.reviewHistory` returns the new event types. Tests: every error in the contract; submit allowed whatever the setting.
- [ ] T013 [US1] Test first, then extend admin-api per contracts/admin-api-course-changes.md: `reviewKind` in `toSummary` and `course.list`, `queueSummary` counting both kinds, `course.get`'s `changes` (`submittedAt`, `waitingCount`, `newRecords`) and `enrolledInCourse`, and `course.approveChanges` in `packages/apis/admin-api/src/procedures/course.ts`, `src/schema/course.ts` and the router. Map the outcomes in `refuse`. Extend `refuseUnseenChanges` (`:353-385`) to run when `changesSubmittedAt` is set. `enrolledInCourse` and `enrolled_in_course` treat a dropped enrolment as not enrolled, as `requireLearnerOrReviewer` does. Tests: list and summary with both kinds; approve from each state; `teaches_course`, `enrolled_in_course` (and a dropped enrolment allowed), `content_changed` for a curriculum edit and for a landing edit, `too_many_changes`.
- [ ] T014 [US1] Test first, then pass the audience at every core-api call site of `isShown` and `filterEffectivelyVisible` per contracts/core-api-audience.md (`procedures/course.ts`, `content-item.ts`, `quiz.ts`, `completion.ts`, `assignment.ts`, `certificate.ts`, `video-question.ts`, `free-preview.ts`, `helpers/free-preview.ts`, `transcript-access.ts`, `discussion-access.ts`, `discussion.ts`), from `requireLearnerOrReviewer`'s result. Add `change: 'new'` to the reviewer's `course.view`. Add a test in `packages/apis/core-api/src/helpers/course-access.test.ts` that lists every call site and fails for one that passes no audience without saying why. Tests: a learner gets `NOT_FOUND` for a waiting item, can't complete it or submit its quiz, and doesn't see it in the outline or the public view; a reviewer sees and plays it, marked new.
- [ ] T015 [US1] Test first, then add the changes bar, the "Waiting for review" badges, the gated publish confirm text and the history labels to the instructor course editor per contracts/portals-ui.md, in `packages/websites/instructor-portal/src/routes/_authenticated/my-courses_/$courseId/` (`-components/course/course-status-actions.tsx` and the curriculum rows). Component tests with `renderWithInstructorApi`: each `changeReview.state`, over the limit, and the badges.
- [ ] T016 [P] [US1] Test first, then add the "Review" column to the queue and the **Changes** section (new records) with **Approve changes** to the admin course screen per contracts/portals-ui.md, in `packages/websites/admin-portal/src/routes/courses/-components/courses-screen.tsx` and `course-review-screen.tsx`, sending `reviewedUpTo` as **Approve** does. Component tests with `renderWithAdminApi`: both kinds in the queue, the changes list, `teachesCourse` and `enrolledInCourse`, a `CONFLICT`.
- [ ] T017 [P] [US1] Test first, then add the changes line to the reviewer banner and the "New" badge to reviewer mode per contracts/portals-ui.md, in `packages/websites/student-portal/src/routes/learn/$courseId/-components/` (`course-page.tsx`, `course-player.tsx` and the outline). Component tests: badges shown only to a reviewer.
- [ ] T018 [US1] Add `submitChanges` and `approveChanges` to the e2e helpers in `packages/e2e/src/helpers/api.ts` and `instructor-portal.ts`, and a scenario `packages/e2e/src/scenarios/course-change-review.e2e.ts`: an approved course with an enrolled learner; publish a new module; the learner, the outline and the public page don't show it; submit; review it as an administrator in reviewer mode; approve; the learner sees it and their progress counts it. Before submitting, a correction to an approved lesson's text reaches the learner at once (SC-006). Take `screenshot()`s of the editor's changes bar, the queue, reviewer mode and the learner's view.
- [ ] T019 [US1] Add `packages/e2e/src/concurrency/course-change-review.e2e.ts`: two administrators approve one submission at once (one wins, one event); an approval at the same moment as the instructor hides a waiting lesson (either the approval is refused, or the lesson is approved hidden and stays hidden). The invariants hold after each.
- [ ] T020 [US1] Check the changed screens (changes bar, badges, queue column, changes section, reviewer badges) against `packages/websites/CLAUDE.md`, using the component tests' rendered states and the e2e screenshots PR CI posts.

---

## Phase 4: User Story 2 - A changed landing page or a replaced video or file waits for approval (Priority: P1)

**Goal**: landing page changes, a new or replaced preview video, and replaced lesson videos and files wait beside the approved versions, and approval switches them over.

**Independent Test**: spec User Story 2 "Independent Test".

- [ ] T021 [US2] Test first, then add `packages/databases/core-table/src/helpers/course-landing-change.ts` (`pendingLandingWrites`: set, clear when equal to live, remove fields, remove the map with its last field) and use it, when the write is gated, from `course.update` (`packages/apis/instructor-api/src/procedures/course.ts`), `courseLandingWrites` (`core-table/src/helpers/course-landing.ts`) and `course.updateImage` (`procedures/course-image.ts`, keeping the live object, detaching a replaced pending image). A removed description or image is held as `null`. Add `course.undoLandingChange` and `pendingLanding` in `course.view` (with `imageUrl`). Tests: each field gated and not; a held removal of the description and of the image, and its approval; undo of each; a pending image replaced and undone is detached; the live values, the page renderer and the search document are unchanged while a change waits.
- [ ] T022 [US2] Test first, then hold gated video replacements per research R-2, through a new `packages/databases/core-table/src/helpers/media-hold.ts` (`holdReplacementWrites`, `undoReplacementWrites`, `releaseReplacementWrites`, research R-13) that every writer below calls:
  - add `previousDurationSeconds` to `packages/databases/core-table/src/entities/content-item.ts` and `course-preview.ts`;
  - `patchReplacement` (`packages/apis/instructor-api/src/helpers/video-replacement.ts`) sets `replacementAwaitingReviewSince` when the write is gated and the item has a `publishedAt` and no `awaitingReviewSince`, whatever its `status`. A `ready` item's `s3Key` and `durationSeconds` become `previousS3Key` and `previousDurationSeconds`; a `pending` or `failed` one is held with no approved version. An approved version already held is kept;
  - `applyTranscodeOutcome` (`packages/events/src/media/transcode-outcome.ts`) holds on `COMPLETE`: `ready`, the new `s3Key`, `previousS3Key` and the approved version's caption tracks kept, no `retirePreviousVersion`;
  - `contentItem.undoReplacement` in `procedures/content-item-video.ts` (and the router), which also abandons a replacement still processing: it removes `submissionNonce`, `mediaConvertJobId` and the transcode-pending attributes, conditioned on the nonce it read, and schedules the orphan's cleanup;
  - the 10-track cap in `applyAdd` (`core-table/src/helpers/caption-tracks.ts:155-165`) counts per version;
  - `asStudentContentItem` (`packages/apis/core-api/src/helpers/playback.ts`) takes the audience and shows a learner `learnerDurationSeconds` and whether the learner's version is playable;
  - admin-api's `approveChanges` retires each replaced version after the commit, as `retirePreviousVersion` does.
  Tests: hold, hold of an approved item whose video is `failed` or `pending` (learners get nothing playable until approval, never the upload), the learner's duration while held, replace again while held, a failed transcode, undo, undo while processing followed by a late `COMPLETE` (nothing changes), approve; a held item whose approved version has 8 tracks still gets the new version's automatic track and translations; a learner's `course.view` shows only the approved version's details; the existing swap tests pass unchanged when not held. Existing tests that replace a video in a published course with review on are updated, and the PR description names this change.
- [ ] T023 [US2] Test first, then hold gated file replacements: `updateContentItemFile` (`packages/apis/instructor-api/src/procedures/content-item-file.ts`) sets `replacementAwaitingReviewSince` on an approved item and, when it has a file, `previousFile` (with its `submissionNonce`), through `media-hold.ts`, and schedules the cleanup of an unapproved replaced upload only. `contentItem.undoReplacement` handles files. Learners' `fileUrl` (`packages/apis/core-api/src/procedures/content-item.ts`) signs `playableFile`, and `asStudentContentItem` shows `previousFile`'s `fileName`, `fileSize` and `mimeType`. admin-api's `approveChanges` schedules the approved file's cleanup after the commit. A permanent delete (`packages/apis/instructor-api/src/helpers/hard-delete.ts`) removes both versions' objects. Tests: hold, replace again, undo, approve, permanent delete while held, and the learner's download and file details while held.
- [ ] T024 [US2] Test first, then gate `coursePreview.create` and `replace` (`packages/apis/instructor-api/src/procedures/course-preview.ts`) with `awaitingReviewSince`, hold the preview's transcode in `applyTranscodeOutcome`, and add `coursePreview.undoReplacement` (abandoning a processing replacement as T022 does), all through `media-hold.ts`. Every gated `create` and `replace` holds, whatever the preview's `status`. Learners' preview reads use the learner version and `learnerDurationSeconds`: `course.publicView` and `course.view`'s `preview.durationSeconds` (`packages/apis/core-api/src/procedures/course.ts:262-263`, shown by `page-renderer/render-course.ts:254`) and the free preview (`packages/apis/core-api/src/helpers/free-preview.ts:74`). Tests as T022 for the preview, plus a new preview with no approved one and a replacement of a `failed` preview, which learners don't see until approval, and the approved duration on the landing page and the rendered public page while a replacement is held.
- [ ] T025 [US2] Test first, then extend `video-transcode-state`, `file-item-shape`, `caption-tracks-valid` and `course-preview-shape`, and add `held-replacement-keeps-approved-version`, in `packages/databases/core-table/src/helpers/invariants/media.ts` per research R-10, with `previousDurationSeconds` added to the `Pick<...>` types in `invariants/snapshot.ts`. A breaking test for each, and a passing case for a hold with no approved version.
- [ ] T026 [P] [US2] Test first, then make `packages/events/src/search/transcript-sync.ts` index the learner's playable version (`playableVersion(item, 'learner')`), so a held replacement's transcript isn't searchable until approval. Tests: held, approved, undone.
- [ ] T027 [US2] Test first, then extend core-api's reviewer outputs per contracts/core-api-audience.md: `course.reviewLanding`'s `proposed` and `preview.change`; `change: 'replaced'` in `course.view`; `version: 'current' | 'approved'` on `contentItem.videoUrl`, `fileUrl` and the preview's URL. Learners ignore `version`. Tests for both audiences.
- [ ] T028 [US2] Test first, then extend admin-api's `course.get` `changes` with `landing` (current and proposed, images as URLs) and `replaced`, in `packages/apis/admin-api/src/procedures/course.ts`. Detach the replaced course image after an approval commits. Tests: each field and media kind.
- [ ] T029 [US2] Test first, then show pending landing values with "Undo change", and held replacements with their text and "Undo change", in the instructor course editor per contracts/portals-ui.md (`packages/websites/instructor-portal/src/routes/_authenticated/my-courses_/$courseId/` landing, image, preview and content item components). Component tests.
- [ ] T030 [P] [US2] Test first, then add the landing two-column comparison and the replaced media list to the admin course screen (`packages/websites/admin-portal/src/routes/courses/-components/course-review-screen.tsx`) per contracts/portals-ui.md. Component tests at both widths' markup.
- [ ] T031 [P] [US2] Test first, then show proposed landing values, "Replaced" badges and the "Show the approved version" toggle in reviewer mode (`packages/websites/student-portal/src/routes/learn/$courseId/-components/`) per contracts/portals-ui.md. Component tests.
- [ ] T032 [US2] Extend `packages/e2e/src/scenarios/course-change-review.e2e.ts`: change the title and image and replace a file (the held video transcode is covered by T022's unit tests and quickstart step 3); the learner, the catalogue and search keep the old ones; submit and approve; all have changed within a minute. A second test undoes the title before submitting. `screenshot()`s of the landing comparison in both portals.
- [ ] T033 [US2] Check the changed screens (landing comparison, undo controls, replaced badges, toggle) against `packages/websites/CLAUDE.md`, as T020, from the component tests' rendered states and the CI screenshots.

---

## Phase 5: User Story 3 - An administrator sends changes back, and the instructor fixes or withdraws them (Priority: P1)

**Goal**: review of changes is a conversation: feedback, fixes, resubmission and withdrawal.

**Independent Test**: spec User Story 3 "Independent Test".

- [ ] T034 [US3] Test first, then add `course.sendBackChanges` to admin-api (`packages/apis/admin-api/src/procedures/course.ts`, schema, router) per contracts/admin-api-course-changes.md, and use the existing request-changes dialog (`-components/request-changes-dialog.tsx`) for a course with changes. Tests: the errors in the contract; the dialog for changes.
- [ ] T035 [US3] Test first, then return the latest change feedback in instructor-api `course.view`'s `changeReview.feedback` (data-model A3), and show the `sent_back` banner, resubmit and withdraw in the changes bar (`packages/websites/instructor-portal/src/routes/_authenticated/my-courses_/$courseId/-components/course/course-status-actions.tsx`). Component tests: banner until resubmitted, plain text with `<b>` and a link.
- [ ] T036 [US3] Extend `packages/e2e/src/scenarios/course-change-review.e2e.ts`: send back with feedback; the learner's view is unchanged; the instructor sees the feedback, a notification and an email (the local inbox); undo one change, resubmit, withdraw; the history shows each step. `screenshot()` of the feedback banner.
- [ ] T037 [US3] Check the changed screens (feedback banner, dialog for changes) against `packages/websites/CLAUDE.md`, as T020, from the component tests' rendered states and the CI screenshots.

---

## Phase 6: User Story 4 - An operator's deployment without review keeps editing as today (Priority: P3)

**Goal**: with review off, nothing waits, and changes left waiting can still be decided.

**Independent Test**: spec User Story 4 "Independent Test".

- [ ] T038 [US4] Test first: with `readCourseReviewSettings` returning `required: false`, every gated write in T011, T021, T022, T023 and T024 applies at once, as today; `course.submitChanges` still accepts changes left waiting; the editor shows the changes bar only while something waits. Tests in the instructor-api procedure tests and `course-status-actions.test.tsx`; fix any code they show is wrong.
- [ ] T039 [US4] **(human)** Run `pnpm dev` with `DISCAVA_COURSE_REVIEW_SETTINGS_REQUIRED=false`, follow quickstart.md "Local stack" step 9, and save screenshots at 375px and 1440px to `tmp/screenshots/pr-<number>/`.

---

## Phase 7: Polish & Cross-Cutting Concerns

- [ ] T040 Update `docs/src/content/docs/en/design/course-review.mdx` with a section "Changes to a published course":
  - which edits wait and which don't (research R-1), and what happens to captions while a replacement waits;
  - how a change is held and what learners see;
  - submitting, the queue's two kinds, reviewer mode's markers, approval as one transaction and its limit;
  - the stage setting and taken-down courses.
  Remove #1723 from "Not covered yet". Add a column or note to `design/live-course-editing.mdx`'s "Actions in a published course" saying which actions wait for review, and update its "Publishing" section. Link the spec from the page's `**Spec:**` line beside the first one.
- [ ] T041 **(human)** Run [quickstart.md](./quickstart.md) "Local stack" steps 1 to 8 against `pnpm dev`, saving screenshots to `tmp/screenshots/pr-<number>/`.
- [ ] T042 **(human)** After the last PR merges and deploys to `discava-development` (a post-merge check), run quickstart "Deployed stage" steps 1 and 2.
- [ ] T043 **(human)** The maintainer confirms or changes the choices this spec made by default (spec "Clarifications"):
  1. only the landing page, new content and replaced media wait for review; text, quiz and other corrections don't;
  2. waiting changes are held beside the approved version, and approval switches a submission over at once;
  3. changes are submitted together and decided as a whole;
  4. instructors can keep editing while changes wait, and approval covers only what the administrator saw;
  5. with review off, nothing waits;
  6. a submission is limited to what fits one approval (about 80 changes);
  7. an administrator enrolled in a course can't review its changes;
  8. price and catalogue details don't wait.
  A changed answer is an amendment to this spec before the phase it affects is merged.
- [ ] T044 Run `pnpm nx affected --target build` and `pnpm nx run @discava/tooling-agent:validate-tasks`, tick every finished task in this file, and close #1723 from this PR.

---

## Dependencies and order

- Phases 1 to 3 (T001 to T020) are one PR and block everything else.
  - Inside it, T002 to T010 (foundational) come before T011 to T020. T004 and T007 can run beside the others ([P]).
  - T018 and T019 need T011 to T014.
  - T016 and T017 can run beside each other once T013 and T014 are in.
- Phase 4 (T021 to T033) needs Phase 3.
- Phase 5 (T034 to T037) needs Phase 3. It may merge before or after Phase 4.
- Phase 6 (T038, T039) needs Phase 4, since it tests Phase 4's gated writes.
- Phase 7 needs every other phase.
- Within a phase, tests come first, and tasks run in ID order except those marked [P].

## Parallel examples

- In the first PR: T004 (media keys) and T007 (notification types) beside T002 and T003. T016 and T017 (two portals) beside each other after T013 and T014.
- In Phase 4: T026 (transcript sync) beside T021 to T025. T030 and T031 beside each other once T027 and T028 are in.

## Implementation strategy

The MVP is Phases 1 to 3:
- no new content reaches learners of a published course without an administrator's approval;
- the administrator reads it exactly as learners will;
- the invariants check after every e2e test that waiting records stay out of learners' sight.

Phase 4 closes the other routes for new material: the landing page and replaced media. Phase 5 makes review of changes a conversation. Phase 6 keeps deployments without review as they are. Phase 7 documents the feature. Each PR runs `pnpm nx affected --target build` before it is opened and stays within its phase's files.

## Traceability

| Requirement | Tasks |
|---|---|
| FR-001 | T003, T011, T021, T022, T023, T024 |
| FR-002 | T011 (records with `publishedAt`), T021 (catalogue not gated), T038 |
| FR-003 | T003, T004, T014, T023, T026 |
| FR-004 | T003, T011 |
| FR-005 | T008, T012 |
| FR-006 | T006, T022 |
| FR-007 | T012, T021, T022, T023, T024 |
| FR-008 | T008 (no editing guard while waiting), T013 |
| FR-009 | T012, T015, T029 |
| FR-010 | T002, T013, T016 |
| FR-011 | T014, T017, T027, T030, T031 |
| FR-012 | T008, T010, T022, T023, T028 |
| FR-013 | T008, T013, T019 |
| FR-014 | T008, T034 |
| FR-015 | T008, T013, T016, T019 |
| FR-016 | T006, T008, T012, T015 |
| FR-017 | T007, T008 |
| FR-018 | T002, T008, T012 |
| FR-019 | T007, T035 |
| FR-020 | T012, T038, T039 |
| FR-021 | T008 |
| FR-022 | T012 |
| FR-023 | T041 |
| FR-024 | T040 |
| SC-001 | T005, T025 (invariants), T018 |
| SC-002 | T018, T032, T036 |
| SC-003 | T018, T032 |
| SC-004 | T041 |
| SC-005 | T009, T013 |
| SC-006 | T018 (a text edit applies at once) |
