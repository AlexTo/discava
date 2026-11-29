---

description: "Task list for admin course review before publishing"
---

# Tasks: Admin Course Review Before Publishing

**Input**: Design documents from `/specs/20261130-002921-admin-course-review/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: The Discava constitution (principle IV) requires them, so they are included:
- unit tests for the review state, every transition, its conditions and races, the reviewer access helper, the procedures and the portals;
- four new invariants with breaking tests;
- a new `packages/e2e` scenario, an extended `phone-width` scenario, and a concurrency test.

Write each task's tests first and see them fail. Never weaken an existing test to make it pass. Two tasks change behaviour that existing tests pin, and each names the change:
- T015 refuses `course.publish` while review is required, and changes every e2e helper that publishes (research R-9);
- T014 adds `viewer` to `course.view`'s output.

**Who runs what**: an automated agent implements these tasks without `pnpm dev` or Docker. It runs unit and component tests, lint, typecheck, `build` and `synth` locally.
- Whenever a task changes which code writes the core table, it also runs `pnpm nx run @discava/tooling-agent:entity-writers` and commits the regenerated `packages/databases/core-table/entity-writers.json`, or the `Invariant coverage` PR check fails.
- The e2e scenarios and concurrency test are written by the agent but run on PR CI (`pr-checks.yml`'s `E2E tests` job).
- Tasks marked **(human)** need a running local stack, a deployed stage or people. A reviewer does them before merge.

**Organization**: Eight phases.
- Phases 1 to 3 are one agent PR, because the issue tooling groups everything up to the first user-story phase. It is the MVP: courses go live only through an administrator's approval, and administrators review them in the student portal.
- Phases 4 to 8 are one PR each, merged in order. Each leaves `main` green and working.
- Story labels:
  - US1: a course goes live only after approval (P1);
  - US2: request changes, withdraw and resubmit (P1);
  - US3: take down and restore (P2);
  - US4: the admin home shows waiting work (P3);
  - US5: a deployment without review (P3).
- Paths are relative to the repository root. Every PR says "Part of #1330", and only the last one closes it.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: which user story the task serves (US1 to US5)
- **(human)**: needs a running local stack, a deployed stage or people; not done by the agent

---

## Phase 1: Setup

**Goal**: confirm that no generator applies.

- [ ] T001 Confirm with the `nx-plugin-for-aws` MCP server (`list-generators`, `generator-guide`) that no generator creates what this feature adds (core-table entities, tRPC procedures in existing APIs, portal routes, a tooling script), as research R-13 expects, and record that in the PR description (constitution II).

---

## Phase 2: Foundational: the review state in core-table and the stage setting

**Goal**: core-table holds the review state, its history and queue, and runs every transition in one transaction with its notifications. The stage setting reaches instructor-api. No API calls the transitions yet.

- [x] T002 Test first, then add the `courseReview` stage setting per research R-6:
  - `CourseReviewSettings { required?: boolean }` on `StageConfig` in `packages/common/infra-config/src/stages.types.ts`, with a value for each stage in `stages.config.ts` (required everywhere);
  - the env override `<STAGE>_COURSE_REVIEW_REQUIRED` in `env-overrides.ts`, following `CAPTION_TRANSLATION_FIELDS`;
  - the default (`required ?? true`) in `packages/infra/src/stacks/course-review-settings.ts`, passed through `ApplicationStage` to the instructor-api stack, which calls `addSetting(fn, 'courseReview', 'Settings', ...)` on the shared router Lambda;
  - `packages/common/server-utils/src/course-review-settings.ts` with `readCourseReviewSettings()` through `readSetting`, and `LOCAL_COURSE_REVIEW = { required: true }` in `local-dev.ts`. Under `LOCAL_DEV=true` the reader honours `DISCAVA_COURSE_REVIEW_SETTINGS_REQUIRED` when it is set, so a reviewer can run `pnpm dev` with review off (T042).
  Tests: the env override parses and rejects a non-boolean; the stack test finds `DISCAVA_COURSE_REVIEW_SETTINGS_REQUIRED` on the router function; the reader returns the local default under `LOCAL_DEV=true`, the env value when set, and the env value when deployed.
- [x] T003 [P] Test first, then add the entities per data-model.md and export them from `entities/index.ts` and `service.ts`:
  - `courseReviewEvent` in `packages/databases/core-table/src/entities/course-review-event.ts`: every attribute `readOnly`, not in the `curriculum` collection;
  - `courseReviewQueueEntry` in `entities/course-review-queue-entry.ts`: one fixed partition, sorted `submittedAt#courseId`;
  - `submittedForReviewAt` and `takedown` on `entities/course.ts`.
  Tests: the rendered keys; `coreTable.collections.curriculum({ courseId })` and `loadCurriculum` don't return review events stored in the course's partition; queue entries come back oldest first.
- [x] T004 Test first, then move `refreshInstructorCourseUpdatedAt` from `packages/apis/instructor-api/src/helpers/course-access.ts` to `packages/databases/core-table/src/helpers/course-instructor.ts` (exported from the package), with both a runner and a `*Writes` form that takes the course's new `updatedAt` explicitly. Consolidate it with core-table's private helper of the same name in `helpers/course-catalogue.ts:53-72`, so there is one. Update every caller. Behaviour is unchanged: the existing instructor-api tests pass as they are, and the invariant `instructor-course-updated-at` still holds.
- [x] T005 Test first, then move publishing into core-table per research R-2: `publishCourseWrites` and `publishCourse` in `packages/databases/core-table/src/helpers/course-review.ts`. Move today's checks and transaction from `packages/apis/instructor-api/src/procedures/course.ts:158-271`: at least one effectively visible item, and witness checks on a module, lesson and item. Generalise it as research R-2 says: an `expectedStatus` (`'draft'` or `'archived'`) for the patch's condition; an existing `publishedAt` kept, not overwritten; and cancellation reasons attributed by exact index, since callers append items after it. Return typed outcomes (`published`, `already_published`, `archived`, `no_visible_content`, `content_changed`) instead of `TRPCError`s. `course.publish` in instructor-api calls it, and maps the outcomes to today's error codes and messages. Tests: every outcome, including the race cases `course.ts:237-260` handles; publishing an `archived` course with `publishedAt` keeps it; extra items appended by a caller don't change which reason is reported; the instructor-api `course.publish` tests pass unchanged.
- [x] T006 Test first, then add `courseReviewState(course)` and `COURSE_REVIEW_MESSAGE_MAX` to `helpers/course-review.ts` per data-model.md "Derived review state". Tests: each row of research R-1's table, including "taken down, resubmitted".
- [x] T007 Test first, then add the four notification types to `packages/databases/core-table/src/helpers/notification-types.ts` per research R-7: `course_review.approved`, `course_review.changes_requested` (with `message`), `course_review.taken_down` (with `message`) and `course_review.restored`. Each links to `/my-courses/<courseId>` in the instructor portal, has email on with its own preference, and puts the message in the body as plain text. Extend `notification-types.test.ts`: the built title, body and link of each; a message with `<b>` and a URL comes through unchanged as text.
- [x] T008 Test first, then add the transitions to `helpers/course-review.ts` per research R-4 and data-model.md "Writes per transition": `submitCourseForReview`, `withdrawCourseFromReview`, `approveCourse` (through `publishCourseWrites`), `requestCourseChanges`, `takeDownCourse` and `restoreTakenDownCourse`.
  - Each takes an actor `{ id, name, role }` and returns a typed outcome: `ok` with the course, `not_found`, `wrong_state`, `teaches_course`, `no_visible_content`, `content_changed` or `already_decided`.
  - Each writes the course, one `courseReviewEvent`, the queue entry (put or delete), one notification per instructor (dedupe `${courseId}:${eventId}`) and the `courseInstructor` refreshes in one transaction, conditioned on the `submittedForReviewAt` or `takedown.at` it read.
  - `publishCourse` (T005) also writes a `published` event.
  Tests:
  - each transition from each allowed state, and refusal from every other;
  - an admin who teaches the course is refused (FR-011);
  - two decisions on one submission (FR-012): the second gets `already_decided`, and only one event and one set of notifications exist;
  - approve after the last visible item was hidden gives `no_visible_content`;
  - approving a resubmitted taken-down course (`archived`) publishes it and keeps its `publishedAt`;
  - takedown records the status it read as `takedown.priorStatus`;
  - restore returns the course to `takedown.priorStatus`: to `published` it runs publish's content check and keeps `publishedAt`; to `archived` it runs no content check and the course stays archived; either way it deletes a resubmitted course's queue entry;
  - takedown of an archived course with no `publishedAt` is refused (`wrong_state`);
  - a concurrent notification to an instructor (a changed `notificationState` version) makes the transition retry and succeed, not report `already_decided` (research R-4);
  - for every transition, `published-at-set`, `draft-course-nothing-archived` and `instructor-course-updated-at` still hold afterwards.
- [x] T009 Test first, then add the invariants in `packages/databases/core-table/src/helpers/invariants/course-review.ts` per research R-10: `course-review-queue-matches-course`, `course-review-state-valid`, `course-published-has-approval` and `course-review-event-actor` (which allows `system` on `published` events). Register them in `invariants/index.ts`, and add `courseReviewEvents` and `courseReviewQueueEntries` to `snapshot.ts` (`TableSnapshot` and `SNAPSHOT_ENTITIES`). Each gets a breaking test in `course-review.test.ts`. Update `invariants/test-fixture.ts` so its published course has a `published` event. Run `invariants-coverage.test.ts`.
- [x] T010 Test first, then add the tooling script `backfill-course-review-events` in `packages/tooling/deploy/src/learning/backfill-course-review-events.ts`, with an Nx target in `packages/tooling/deploy/project.json` and a line in `packages/tooling/deploy/CLAUDE.md`. For every published course with no publishing event, it writes a `published` event with actor `system` (a scan, outside a user request; data-model A7). It reports one line per course ("Backfilled" or "Already recorded") and is safe to run twice. In the same task, `packages/tooling/deploy/src/learning/my-learning-load.ts:76-87` writes a `published` event for each course it seeds, through the core-table helper. Tests: with an in-memory table, the backfill writes once and reports "Already recorded" on a second run.

---

## Phase 3: User Story 1 - A course goes live only after an administrator approves it (Priority: P1) 🎯 MVP

**Goal**: instructors submit; administrators see the queue, read the course in the student portal as reviewers, and approve. Direct publishing is refused while review is required.

**Independent Test**: spec User Story 1.

- [x] T011 [US1] Test first, then add `course.submitForReview` to `packages/apis/instructor-api/src/procedures/course-review.ts`, with schemas in `src/schema/course.ts`, and wire it in `router.ts` per [contracts/instructor-api-course-review.md](./contracts/instructor-api-course-review.md). Map each core-table outcome to the contract's error. Add `review` (state, required, submittedAt, latestDecision) to `course.view`'s output. In the same task, make `course.archive` conditional: refused with `CONFLICT` "Withdraw the course from review before archiving it" while waiting, with `notExists(submittedForReviewAt)` in its condition. That way the new invariants can't be broken from `main` once submitting exists.
  Tests: submit from draft; refusal of an empty course, of a course already waiting, of a plain archived course; a co-instructor can submit; `course.view` shows each state; archive while waiting is refused, and from draft and published is unchanged.
- [ ] T012 (core-api `course.listByInstructor` done; instructor-api `analytics.courseSummaries` still to do) [US1] Test first, then add `reviewState` to core-api `course.listByInstructor` (`packages/apis/core-api/src/schema/course.ts` and its procedure) and to instructor-api `analytics.courseSummaries`, per research R-12 and [contracts/instructor-api-course-review.md](./contracts/instructor-api-course-review.md): the state only, never feedback or a reason. Tests: each state comes through; a caller who isn't the instructor sees the state but no feedback or reason.
- [x] T013 [US1] Test first, then add the admin-api `course` router in `packages/apis/admin-api/src/procedures/course.ts`, with `src/schema/course.ts`, per [contracts/admin-api-course.md](./contracts/admin-api-course.md): `course.list` (every state; `in_review` from the queue), `course.get` (summary, visible counts, history, `teachesCourse`), `course.queueSummary` and `course.approve`. Tests:
  - paging and cursor errors;
  - each state's order (oldest submission first for `in_review`, newest course first otherwise);
  - `taken_down` and `archived` split the archived courses;
  - approve publishes and notifies the instructors, and is refused with `FORBIDDEN` for an admin who teaches the course and `CONFLICT` for a course no longer waiting;
  - a caller without the `admin` group is refused.
  Regenerate `entity-writers.json`.
- [x] T014 [US1] Test first, then add `requireLearnerOrReviewer` in `packages/apis/core-api/src/helpers/course-access.ts` per [contracts/core-api-reviewer-access.md](./contracts/core-api-reviewer-access.md), and use it in the read procedures research R-5 lists.
  - Give the shared helpers `requireDiscussionAccess` (`helpers/discussion-access.ts`), `loadQuiz` (`procedures/quiz.ts`) and `loadVideo` (`procedures/video-question.ts`) a `mode: 'read' | 'write'` parameter, defaulting to `'write'`. Only `'read'` accepts a reviewer.
  - Add `course.reviewLanding` and `course.reviewPreviewVideoUrl`. The second goes in the dedicated signing function's operation list (`packages/common/constructs/src/app/apis/core-api.ts:66-71`).
  - Show a reviewer the video questions in every reviewable state (`video-question.ts:137`, `content-item.ts:117-120`).
  - `course.view` gains `viewer: 'learner' | 'reviewer'` in its output. This is an outright change to its output schema (constitution VII); every test that compares its whole output is updated in this task and names it.
  - Tests:
    - the table in the contract, row by row;
    - an enrolled administrator is a learner;
    - a reviewer gets the landing page, signed preview, video and file URLs, the quiz's questions, the video questions of a course waiting for review, and the discussion list;
    - every write in the contract's list refuses a reviewer exactly as a user who isn't enrolled: `contentItem.complete`, `saveVideoPosition`, `quiz.submitAttempt`, `videoQuestion.answer`, `assignment.uploadUrl`, `assignment.submit`, every discussion write (`ask`, `answerPrompt`, `reply`, `vote`, `accept`, `report`, `removeOwn`), `review.post`, `edit` and `delete`, `course.enrol`, `unenrol`, `dismissFirstLessonPrompt` and `payment.checkout`;
    - `course.reviewLanding` is `NOT_FOUND` for anyone who isn't a reviewer;
    - a test that walks `appRouter`'s procedures and fails unless each is in the "accepts a reviewer" or the "doesn't" list.
- [ ] T015 [US1] (instructor-api part done: `course.publish` refuses while review is required, tests run with it required and not; e2e helpers remain) Test first, then make `course.publish` in `packages/apis/instructor-api/src/procedures/course.ts` refuse with `PRECONDITION_FAILED` "Submit the course for review" while `readCourseReviewSettings().required` is true (FR-001). This changes behaviour existing tests pin, so in the same task:
  - instructor-api `course.publish` tests run with review required and not required;
  - add `publishThroughReview(clients, courseId)` to `packages/e2e/src/helpers/api.ts`: submit as the course's instructor, then approve with a fresh administrator from `apiUser(name, ['admin'])`;
  - change `createPublishedCourseViaApi` (`helpers/api.ts:235`), `helpers/assignment.ts:51`, `helpers/certificate.ts:203`, `helpers/payment.ts:55` and every remaining direct `course.publish.mutate` in `packages/e2e/src` to `publishThroughReview`;
  - change the UI helper `publishCourse` (`helpers/instructor-portal.ts:103-110`) to submit in the portal, then approve through the admin API;
  - change `packages/e2e/src/seed-local-courses.ts` the same way.
  Research R-9 records why. Each scenario's behaviour under test is unchanged; only how its course gets published changes. Say so in the PR description.
- [ ] T016 [P] [US1] Test first, then in the instructor portal (`packages/websites/instructor-portal/src/routes/_authenticated/my-courses_/$courseId/-components/course/course-status-actions.tsx` and `lib/course-status.ts`) per [contracts/portals-ui.md](./contracts/portals-ui.md):
  - "Submit for review" replaces "Publish" when `review.required`;
  - the "Waiting for review since <date>" text;
  - the "Waiting for review" badge in every label map (`route.tsx`, `my-courses/route.tsx`, `_authenticated/index.tsx`, `dashboard/route.tsx`), made exhaustive over the review state with no `?? 'Draft'` fallback, read from `review.state` in the editor and `reviewState` in the lists (T012);
  - the "Waiting for review" My Courses tab.
  Component tests: each state's actions and badge; the submit dialog's `PendingButton` and status message.
- [ ] T017 [P] [US1] Test first, then add the admin portal's course screens per [contracts/portals-ui.md](./contracts/portals-ui.md), with "Courses" in `components/app-layout.tsx`:
  - `packages/websites/admin-portal/src/routes/courses/index.tsx` and `-components/courses-screen.tsx`: the state picker in the URL, the stacking table, "Show more", "Open a course";
  - `routes/courses/$courseId.tsx` and `-components/course-review-screen.tsx`: the summary, "Open as a learner" to `portals.StudentPortal`, the history, and Approve with its confirm dialog. When `teachesCourse` is true, the "another administrator must review it" text replaces the actions.
  Component tests: each state's table, an empty queue ("No courses are waiting for review"), parsing a pasted student and instructor link and a bare ID, approve's `CONFLICT` shown in the dialog.
- [ ] T018 [P] [US1] Test first, then add reviewer mode to the student portal's course routes (`packages/websites/student-portal/src/routes/learn/$courseId/*.tsx`, `hooks/use-course-player.ts`) per [contracts/portals-ui.md](./contracts/portals-ui.md):
  - the banner;
  - read-only as for an archived course;
  - the landing page at `/learn/<id>` from `course.reviewLanding`, with the price, the preview video and "Start reviewing" in place of Enrol or Buy; `/start` opens the course home;
  - none of the learner's own queries: `course.myEnrolment`, `myLessonProgress`, `myItemCompletions`, `quiz.myAttempts`, `assignment.mySubmission`, `certificate.requirements`, `review.mine`, `payment.myOrder`.
  Component tests: with `viewer: 'reviewer'`, no completion control, quiz submit or posting form is shown; the banner is there; the landing page shows the price and no Enrol or Buy; none of those eight queries is made.
- [ ] T019 [US1] Add the e2e scenario `packages/e2e/src/scenarios/course-review.e2e.ts` for User Story 1, with `screenshot()` at each step:
  - an instructor submits;
  - a student can't find the course;
  - an administrator opens it from the queue and, as a learner, plays the video and opens each item;
  - afterwards no completion, video position or quiz attempt exists for the administrator;
  - the administrator approves;
  - the student finds and enrols in it.
  Add the admin course screens and the reviewer banner to `phone-width.e2e.ts`.
- [ ] T020 [US1] Add the concurrency test `packages/e2e/src/concurrency/course-review.e2e.ts` (Playwright only runs `concurrency/**/*.e2e.ts`, `packages/e2e/playwright.config.ts:11`): two administrators approve the same submission at the same moment. Exactly one succeeds, the other gets `CONFLICT`, and there is one `approved` event and one notification per instructor.
- [ ] T021 [US1] Check the changed screens (instructor course editor, admin Courses and course screens, student reviewer mode) against `packages/websites/CLAUDE.md`: at 375px and 1440px; loading, empty, error and long content (a 90-character title); keyboard only.

---

## Phase 4: User Story 2 - Request changes, withdraw and resubmit (Priority: P1)

**Goal**: administrators send a course back with feedback; instructors see it, withdraw or resubmit.

**Independent Test**: spec User Story 2.

- [ ] T022 [US2] Test first, then add `course.requestChanges` to the admin-api `course` router per [contracts/admin-api-course.md](./contracts/admin-api-course.md), with `MessageSchema` (1 to 5,000 characters, trimmed). Tests: feedback required and bounded; the course returns to draft; instructors notified with the feedback; `FORBIDDEN` and `CONFLICT` as for approve.
- [ ] T023 [US2] Test first, then add `course.withdrawFromReview` and `course.reviewHistory` to `packages/apis/instructor-api/src/procedures/course-review.ts` per [contracts/instructor-api-course-review.md](./contracts/instructor-api-course-review.md). Tests: withdraw from each allowed state and refusal otherwise; the history is newest first with names, not IDs.
- [ ] T024 [P] [US2] Test first, then in the instructor portal per [contracts/portals-ui.md](./contracts/portals-ui.md): the decision banner for `changes_requested` (who, when, the message as plain text with line breaks), "Withdraw from review", and the "Review history" section. Component tests: the banner shows until resubmission; a message with `<script>` renders as text; withdraw's focus returns to the actions.
- [ ] T025 [P] [US2] Test first, then add "Request changes" to the admin course screen: a dialog with a required feedback field, a 5,000-character counter tied by `aria-describedby`, `useDiscardGuard`, and errors shown in the dialog. Component tests: submitting empty focuses the field with its error; Escape with typed text asks before discarding; `CONFLICT` shows in the dialog.
- [ ] T026 [US2] Extend `course-review.e2e.ts` for User Story 2, with `screenshot()`s: the administrator requests changes; the instructor sees the feedback in the editor and a notification; edits and resubmits; the administrator sees both submissions and the earlier feedback in the history; the instructor withdraws a second course from review.
- [ ] T027 [US2] Add to `packages/e2e/src/concurrency/course-review.e2e.ts`: an administrator's approval and the instructor's withdrawal at the same moment. Exactly one takes effect, and the invariants hold.
- [ ] T028 [US2] Check the changed screens against `packages/websites/CLAUDE.md`, as T021, including feedback of 5,000 characters and a 70-character word with no spaces.

---

## Phase 5: User Story 3 - Take down and restore (Priority: P2)

**Goal**: administrators take a published or archived course down and bring it back; instructors can't get round it.

**Independent Test**: spec User Story 3.

- [ ] T029 [US3] Test first, then add `course.takeDown` and `course.restore` to the admin-api `course` router per [contracts/admin-api-course.md](./contracts/admin-api-course.md). Tests:
  - take down from published and from an archived course with `publishedAt`, with a reason required; an archived course never published is refused;
  - the course becomes archived with `takedown`, and instructors are notified with the reason;
  - restore from taken down and from taken down and resubmitted, keeping `publishedAt`; restore to published of a course with no visible content left is refused with publish's message;
  - a course archived by its instructor, then taken down, restores to `archived`, not `published`; the instructor's `course.restore` then brings it back to `published` as for any archived course, and the invariants hold;
  - `FORBIDDEN` and `CONFLICT` as for approve.
- [ ] T030 [US3] Test first, then in instructor-api per [contracts/instructor-api-course-review.md](./contracts/instructor-api-course-review.md):
  - `course.restore` refuses a taken-down course;
  - `course.archive` refuses one;
  - `course.submitForReview` accepts one;
  - curriculum writes are allowed on a taken-down course but not on a plain archived one (`helpers/curriculum-guards.ts:64` `requireCourseNotArchived`, `helpers/ancestor-writes.ts:75` `activeCourseCheck`);
  - `course.archive`'s and `course.restore`'s conditions gain `notExists(takedown)`, so a takedown that lands between the instructor's read and write wins.
  Tests: archive-then-restore can't bring a taken-down course back (spec Edge Cases); editing a lesson of a taken-down course works; editing a plain archived course is still refused.
- [ ] T031 [US3] Test first, then check every learner-facing path treats a taken-down course as archived: catalogue, search, suggestions, category pages, public course page, instructor profile, sitemap, checkout, free enrolment, free preview and coupons, and My Learning for an enrolled learner (read-only). Add a core-api test for each that takes a course down through the core-table helper and calls the procedure. Add one test that an instructor's edit to a taken-down course (hiding a lesson) recalculates enrolled learners' progress and keeps the progress invariants, as for a published course (data-model.md impact check). No production change is expected (research R-1). If one is needed, it goes in this task and the PR says why.
- [ ] T032 [P] [US3] Test first, then in the instructor portal:
  - the "Taken down" badge and My Courses tab;
  - the decision banner for `taken_down` while it is taken down;
  - an editable editor for a taken-down course: `readOnly = archived && !takedown` in `route.tsx:173-177`, and the same in the other editing gates, `quiz-builder-dialog.tsx:65`, `video-questions-dialog.tsx:77` and `questions/-components/lessons.ts:47`;
  - "Submit for review" with no Archive or Restore, and the visible text "An administrator took this course down".
  Component tests for each.
- [ ] T033 [P] [US3] Test first, then add "Take down" (a dialog with a required reason, the counter, `useDiscardGuard` and the consequence text) and "Restore" (a confirm dialog) to the admin course screen, and the `taken_down` state to the list. Component tests as T025.
- [ ] T034 [US3] Extend `course-review.e2e.ts` for User Story 3, with `screenshot()`s:
  - a learner enrols;
  - the administrator takes the course down;
  - it is gone from search, the public page and the instructor profile;
  - checkout is refused;
  - the enrolled learner reads it read-only;
  - the instructor sees the reason, edits a lesson and resubmits;
  - the administrator approves, and it is back in search.
  Then take it down again and restore it directly: it is back in search. Then the instructor archives it, the administrator takes it down and restores it: it stays archived and out of search.
- [ ] T035 [US3] Add to `packages/e2e/src/concurrency/course-review.e2e.ts`:
  - an administrator's takedown and the instructor's archive of a published course at the same moment: the course ends taken down, never restorable by the instructor;
  - an administrator's takedown and the instructor's restore of an archived course at the same moment: the course never ends `published` with `takedown` set.
  The invariants hold after each.
- [ ] T036 [US3] Check the changed screens against `packages/websites/CLAUDE.md`, as T021.

---

## Phase 6: User Story 4 - The admin home shows waiting work (Priority: P3)

**Goal**: administrators see the queue's size and age without opening it.

**Independent Test**: spec User Story 4.

- [ ] T037 [US4] Test first, then add the "Course review" card to `packages/websites/admin-portal/src/routes/index.tsx` from `course.queueSummary` per [contracts/portals-ui.md](./contracts/portals-ui.md): the count, the oldest's age in words, and a link to `/courses`; "No courses are waiting for review." when empty; a failed load with "Try again". Component tests for each state. Extend `course-review.e2e.ts`: the count before and after an approval.
- [ ] T038 [US4] Check the admin home against `packages/websites/CLAUDE.md`, as T021.

---

## Phase 7: User Story 5 - A deployment without review (Priority: P3)

**Goal**: with `courseReview.required` off, instructors publish directly, and takedown still works.

**Independent Test**: spec User Story 5.

- [ ] T039 [US5] Test first, then cover the setting off in instructor-api and the instructor portal:
  - `course.publish` publishes and writes a `published` event;
  - `course.view` returns `review.required: false`;
  - the portal shows "Publish" for a draft, and "Ask for it to be restored" (the submit action, so it puts the course in the queue) for a taken-down course.
  Tests in `course.test.ts` and the portal's component tests, with the setting mocked off. Add a core-table test for FR-024: a course published with review off stays published, and the invariants hold, once review is on. The e2e suite runs with review required only (research R-9). So this PR carries the `no-ui-screenshots` label, says why in its description, and relies on T042 for screenshots.
- [ ] T040 [US5] Document the setting in `packages/common/infra-config/CLAUDE.md` and in the design page's "Stage setting" section (T043): what it changes, its default, and that switching it on leaves published courses published (FR-024).

- [ ] T041 [US5] Check the changed instructor portal screens (Publish with review off, "Ask for it to be restored") against `packages/websites/CLAUDE.md`, as T021, using the component tests' rendered states.
- [ ] T042 [US5] **(human)** Run `pnpm dev` with `DISCAVA_COURSE_REVIEW_SETTINGS_REQUIRED=false` and check User Story 5 by hand: publish a draft directly, take it down as Carol, and see "Ask for it to be restored" as Alice. Save screenshots at 375px and 1440px to `tmp/screenshots/pr-<number>/`, standing in for the e2e screenshots this phase can't take.

---

## Phase 8: Polish & Cross-Cutting Concerns

- [ ] T043 Write `docs/src/content/docs/en/design/course-review.mdx` with a `**Spec:**` link to this folder:
  - the lifecycle diagram (d2) from data-model.md;
  - the states and transitions;
  - reviewer mode, and why it is read-only;
  - takedown and what learners keep;
  - the stage setting;
  - the backfill script;
  - the follow-ups (notifying administrators, re-review of edits, title search).
  Add it to `design/index.mdx`'s table. In `design/live-course-editing.mdx`'s "Lifecycle of a course", link to it and note that publishing goes through review.
- [ ] T044 Open the follow-up issues named in the design page: notifying administrators of new submissions (research R-7), re-review of edits to a published course, and finding courses by title in the admin portal. Link them from the design page.
- [ ] T045 **(human)** Run [quickstart.md](./quickstart.md) "Local stack" steps 1 to 9 against `pnpm dev`, saving screenshots to `tmp/screenshots/pr-<number>/`.
- [ ] T046 **(human)** After the last PR merges and deploys to `discava-development` (a post-merge check, as course-outline's T028 was), run `backfill-course-review-events` against the stage's table, then quickstart "Deployed stage" steps 2 and 3: real Cognito sign-in to the student portal as the administrator, a video playing in reviewer mode through CloudFront cookies, and the two emails' plain-text feedback and reason.
- [ ] T047 **(human)** The maintainer confirms or changes the choices this spec made by default (spec "Clarifications"):
  1. review applies to first publication and to bringing back a taken-down course, not to edits;
  2. a takedown leaves enrolled learners read-only access, as an archive does;
  3. administrators review in the student portal's player, read-only;
  4. administrators aren't notified of submissions yet;
  5. review is required on every stage by default, local development included;
  6. an administrator can't review a course they teach;
  7. instructors can keep editing while a course waits, and approval publishes it as it is then.
  A changed answer is an amendment to this spec before the phase it affects is merged.

---

## Dependencies and order

- Phases 1 to 3 (T001 to T021) are one PR and block everything else.
  - Inside it, T002 to T010 (foundational) come before T011 to T020. T003 and T010 can run beside the others ([P]).
  - T015 needs T011 and T013, because the e2e helpers call `submitForReview` and `approve`.
  - T016 to T018 can run beside each other once their contracts are fixed.
- Phase 4 (T022 to T028) needs Phase 3.
- Phase 5 (T029 to T036) needs Phase 4: it reuses the dialog of T025 and the banner of T024.
- Phase 6 (T037, T038) and Phase 7 (T039 to T042) each need Phase 3 only, and may merge in either order after Phase 5.
- Phase 8 needs every other phase.
- Within a phase, tests come first, and tasks run in ID order except those marked [P].

## Parallel examples

- In the first PR: T003 (entities) beside T002 (setting). T010 (backfill) once T008 exists. T016, T017 and T018 (the three portals) beside each other after T011 to T014.
- In Phase 4: T024 (instructor portal) beside T025 (admin portal) once T022 and T023 are in.
- In Phase 5: T032 beside T033 once T029 and T030 are in.

## Implementation strategy

The MVP is Phases 1 to 3:
- no course reaches learners without an administrator's approval;
- administrators read the course exactly as learners will;
- every way the test suite publishes goes through review, so the invariant `course-published-has-approval` is exercised after every e2e test.

Phase 4 makes review a conversation rather than a stamp. Phase 5 adds the backstop for edits after approval. Phases 6 and 7 are small and independent. Phase 8 documents the feature and opens its follow-ups. Each PR runs `pnpm nx affected --target build` before it is opened and stays within its phase's files.

## Traceability

| Requirement | Tasks |
|---|---|
| FR-001 | T015, T039, T042 |
| FR-002 | T008, T011 |
| FR-003 | T019, T031 |
| FR-004 | T023, T026 |
| FR-005 | T008 (no editing guard on waiting drafts), T026 |
| FR-006 | T013, T017 |
| FR-007 | T014, T018, T019 |
| FR-008 | T005, T008, T013 |
| FR-009 | T022, T025 |
| FR-010 | T011, T024 |
| FR-011 | T008, T013, T017 |
| FR-012 | T008, T020, T027 |
| FR-013 | T013, T017 |
| FR-014 | T029, T033 |
| FR-015 | T031, T034 |
| FR-016 | T031, T034 |
| FR-017 | T030, T032 |
| FR-018 | T029, T033 |
| FR-019 | T007, T008 |
| FR-020 | T007 (own email preference per type) |
| FR-021 | T013 (`queueSummary`), T037 |
| FR-022 | T003, T008, T013, T023 |
| FR-023 | T002, T015, T039 |
| FR-024 | T010, T039, T040 |
| FR-025 | T007, T024 |
| FR-026 | T002 (`LOCAL_COURSE_REVIEW`), T045 |
| FR-027 | T043 |
| SC-001 | T009 (`course-published-has-approval`), T015 |
| SC-002 | T045 |
| SC-003 | T019, T026 |
| SC-004 | T034 |
| SC-005 | T009 (`course-review-event-actor`), T013 |
| SC-006 | T010, T046 |
