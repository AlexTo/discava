# Research: Admin Course Review Before Publishing

Each decision below resolves an unknown from [plan.md](./plan.md)'s Technical Context, or a fact the code showed that the spec could not. Line numbers are on `main` at `997e7994`.

## R-1: How the review state is stored on the course

**Decision**: `course.status` keeps its three values (`draft`, `published`, `archived`). Two optional attributes carry the review state:

- `submittedForReviewAt` (ISO string): set while the course waits for review, absent otherwise.
- `takedown` (map `{ at, byUserId, byName, reason, priorStatus }`): set while the course is taken down, absent otherwise. `priorStatus` (`'published'` or `'archived'`) is the status the course had when it was taken down, which an administrator's restore returns it to.

From them, one pure function `courseReviewState(course)` in core-table gives the five states the spec names:

| State | `status` | `submittedForReviewAt` | `takedown` |
|---|---|---|---|
| Draft | `draft` | absent | absent |
| Waiting for review | `draft` | set | absent |
| Published | `published` | absent | absent |
| Taken down | `archived` | absent | set |
| Taken down, resubmitted | `archived` | set | set |
| Archived | `archived` | absent | absent |

**Rationale**:

- **A waiting course must behave as a draft everywhere** (FR-003). About 40 checks treat anything but `published` as not visible (`course.ts:112, 218`, `enrolment.ts:54, 69, 98`, `payment.ts:80`, the search, suggest, category, sitemap and profile queries, `order.ts` at eight places). The draft-only editing paths depend on `status === 'draft'` too: hidden-by-default records and permanent delete (`curriculum-guards.ts:15-17, 131`), the portal's `draft` flags (`route.tsx:173-177`), and the invariants `published-at-set` and `draft-course-nothing-archived` (`invariants/curriculum.ts:46-75, 213-230`). Keeping `draft` keeps all of them correct with no change.
- **A taken-down course must behave as an archived one for learners** (clarification 2, FR-016). Archived already means:
  - read-only for enrolled learners (`completion.ts:120`, `content-item.ts:121, 182`, `quiz.ts:257`, `assignment.ts:193`, `video-question.ts:185`, `discussion.ts:153`; the portal at `use-course-player.ts:265`);
  - shown as archived on My Learning (`my-enrolments.ts:96`);
  - closed to new enrolments, checkouts, coupons and previews;
  - a checkout that settles afterwards is refunded as undeliverable (`order.ts:411, 536`).
  Using `archived` gets all of that, and the closed output enums (`core-api/src/schema/course.ts:11`, `schema/enrolment.ts:89`) need no new value.
- **A new status value would break closed schemas and fallbacks.** It would need changes in at least ten places: the entity type, three API `CourseStatusSchema`s, the admin review `COURSE_STATUSES`, `transcript-reindex.ts:36`'s `STATUSES`, the portal badge maps that silently fall back to "Draft", and the fixtures. An unknown status reaching My Learning would fail output validation (`my-enrolments.ts:96` filters `!== 'draft'` but the output enum is `['published','archived']`).

**Alternatives considered**:

- New status values `in-review` and `taken-down`: rejected for the reasons above.
- A separate `courseReview` record holding the state, with `course` untouched: rejected. Every visibility check would need a second read to know whether a published course is taken down, and the transaction that publishes has to change `course` anyway.

## R-2: Who writes the review state, and where the publish rule lives

**Decision**: one core-table helper, `helpers/course-review.ts`, owns every review transition: `submitCourseForReview`, `withdrawCourseFromReview`, `approveCourse`, `requestCourseChanges`, `takeDownCourse` and `restoreTakenDownCourse`. instructor-api and admin-api call it and never write these attributes themselves. The checks and transaction that `publishCourse` runs today (`instructor-api/src/procedures/course.ts:158-271`) move into core-table as `publishCourseWrites` and `publishCourse`, which the instructor's direct publish (review off), `approveCourse` and `restoreTakenDownCourse` (when it restores to `published`) all use. Two parameters generalise it:

- `expectedStatus` (`'draft'` or `'archived'`): today's patch is conditioned on `status = 'draft'` (`course.ts:200-204`), but a resubmitted or restored taken-down course is `archived`.
- `publishedAt` is kept when it is already set. It records when the course was first open to learners (`invariants/curriculum.ts:46-50`, `student-activity.ts:311-330`), and a takedown must not move it. Today's draft-only publish never has one, so its behaviour is unchanged.

Callers append their own items after the publish items, so cancellation reasons are attributed by exact index, not by today's `failedAt(reasons, 1, reasons.length)` range (`course.ts:244`).

core-table already has a private `refreshInstructorCourseUpdatedAt` that reads the course back after its write (`helpers/course-catalogue.ts:53-72`). The two are consolidated into one exported helper with a `*Writes` form that takes the course's new `updatedAt` explicitly (the course entity accepts it, `entities/course.ts:151-157`). `refreshInstructorCourseUpdatedAt` (`instructor-api/src/helpers/course-access.ts:26-43`) moves into core-table too, because admin-api writes now patch `course`, and the invariant `instructor-course-updated-at` needs every course write to refresh it.

**Rationale**:

- Constitution IV: a rule that spans writers (instructor-api and admin-api) goes through a shared core-table helper with an invariant.
- The `Invariant coverage` PR check counts which packages write `course` (`entity-writers.json:65-75`: today core-table and instructor-api). Writing through core-table keeps admin-api off that list.
- The publish rule ("at least one effectively visible item, checked in the same transaction") must hold for approval exactly as for publishing (FR-008). One function means one rule.
- The certificate revoke and restore helpers are the precedent: state change, event and notification in one transaction (`helpers/certificate.ts:404-470`), with an actor role.

**Alternatives considered**: implementing approve in admin-api by calling instructor-api: rejected, because APIs don't call each other here, and admin-api would still write the queue and event.

## R-3: The review history and the queue

**Decision**: two new entities.

- **`courseReviewEvent`**: append-only, every attribute `readOnly`, as `certificateEvent` (`entities/certificate-event.ts`). Partition `courseId`, sort `occurredAt#eventId` (UUIDv7). Not in the `curriculum` collection, so curriculum reads don't load it. Types: `submitted`, `withdrawn`, `approved`, `changes_requested`, `taken_down`, `restored`, `published` (a direct publish with review off, or a backfilled course). Holds the actor's ID, name and role, and the feedback or reason.
- **`courseReviewQueueEntry`**: one per waiting course, in one fixed partition, sorted `submittedAt#courseId`. Written in the submit transaction and deleted in the same transaction as the withdrawal or decision.

**Rationale**:

- The queue must list waiting courses oldest submission first (FR-006). `course.byStatus` (`gsi1`, pk `status`, sk `courseId`) would return every draft in creation order, and the waiting ones would have to be filtered out of all drafts. The table has only two GSIs, both used, and an index needs a planned access pattern (constitution V). A small entity in one partition is a single key query, already ordered.
- The queue is small (tens of entries, spec Assumptions), so one partition is far from any throughput limit. `paymentChange` keeps a global partition for the same reason.
- The admin home's count and oldest age (FR-021) read the same partition: count the entries, and take the first.
- Instructors see a course's decisions and feedback (FR-010, FR-022) by querying its events newest first. That needs no extra state on the course for "latest feedback".

**Alternatives considered**:

- A sparse GSI on `submittedForReviewAt`: rejected, because there is no free GSI, and a third index costs every course write.
- Storing the history as a list on the course: rejected. The course record is read on every learner request, and the history grows without bound.

## R-4: Every transition, with its conditions

| Transition | Who | From | To | Condition checked in the transaction |
|---|---|---|---|---|
| Submit | instructor of the course | Draft; Taken down | Waiting; Taken down, resubmitted | `submittedForReviewAt` absent, status as expected, at least one visible item (as publish) |
| Withdraw | instructor of the course | Waiting; Taken down, resubmitted | Draft; Taken down | `submittedForReviewAt` equals the value read |
| Approve | admin, not an instructor of the course | Waiting; Taken down, resubmitted | Published | as Withdraw, plus publish's visible-item checks (`expectedStatus` `draft` or `archived`); keeps an existing `publishedAt`; clears `takedown` |
| Request changes | admin, not an instructor | Waiting; Taken down, resubmitted | Draft; Taken down | as Withdraw |
| Take down | admin, not an instructor | Published; Archived with `publishedAt` (not taken down) | Taken down | `takedown` absent, `publishedAt` exists, status as read; records the status read as `takedown.priorStatus` |
| Restore | admin, not an instructor | Taken down (either) | `takedown.priorStatus`: Published or Archived | `takedown.at` equals the value read; to Published, plus publish's visible-item checks (`expectedStatus` `archived`) and keeps `publishedAt`; to Archived, no content check; clears `submittedForReviewAt` and the queue entry if set |
| Publish (direct) | instructor of the course | Draft | Published | review **not** required, plus today's checks |

Restore lifts the takedown and nothing more. A course its instructor archived before the takedown goes back to archived, so an administrator never republishes a course its instructor retired. The instructor can then restore it from archive as today, because it has `publishedAt` and no `takedown`.

Every transition writes one `courseReviewEvent`. Submit writes a queue entry, and anything leaving the waiting state deletes it. Decisions, takedowns and restores also write one notification per instructor (R-7). All of it happens in one transaction, with `refreshInstructorCourseUpdatedAt`'s writes.

**Concurrency** (FR-012, spec Edge Cases): a transition is conditioned on the exact `submittedForReviewAt` or `takedown.at` it read. Two decisions, or a decision and a withdrawal, can't both apply. The loser's transaction is cancelled at the course's condition, and the helper reports `already_decided` (shown as "The course is no longer waiting for review"). This is the pattern of `publishCourse`'s cancellation handling (`course.ts:237-260`).

`notificationWrites` conditions on each recipient's `notificationState` version (`helpers/notification.ts:120-163`), so an unrelated notification to an instructor can cancel a decision. A cancellation at a notification item is retried, re-reading the state, up to 3 times, as `publishNotification` does (`notification.ts:166-203`). Only a cancellation at the course's condition is `already_decided`. Reasons are attributed by index.

**Instructor guards changed in instructor-api**:

- `archiveCourse` (`course.ts:121-150`) is an unconditional patch today. It becomes conditional, in the same PR that adds submitting (so the new invariants can't be broken from `main`): refused while waiting for review (the instructor withdraws first, spec Edge Cases), with `notExists(submittedForReviewAt)` in its condition. Later, it is also refused when taken down, with `notExists(takedown)`.
- `restoreCourse` (`course.ts:273-310`) maps archived to `publishedAt ? published : draft`, conditioned only on `status = archived` (`course.ts:292`). It is refused when `takedown` is set, and its condition gains `notExists(takedown)`, so a takedown landing between the instructor's read and write can't be undone by the restore. Otherwise an instructor could archive and restore a taken-down course straight back to published.
- `publishCourse` is refused with PRECONDITION_FAILED "Submit the course for review" when review is required (FR-001).
- Editing a taken-down course is allowed (spec US3, scenario 5). `requireCourseNotArchived` (`curriculum-guards.ts:64`) and `activeCourseCheck` (`ancestor-writes.ts:75`) accept an archived course with `takedown` set. In the portal, `readOnly` (`route.tsx:173-177`) becomes `archived && !takedown`, and so do the three other gates that block editing an archived course: `quiz-builder-dialog.tsx:65`, `video-questions-dialog.tsx:77` and `questions/-components/lessons.ts:47`.
- **Learners' progress on an editable taken-down course.** Progress recalculation runs on any visibility change, whatever the course's status (`events/src/progress/progress-recalculation.ts:51-61`). An instructor's edit to a taken-down course can therefore change enrolled learners' progress while they can only read it. This is the same thing that happens when a published course is edited (live course editing), and recalculation keeps the progress invariants. It is accepted, and tested (tasks.md T031).

## R-5: How an administrator reads a course as a learner

**Decision**: in the student portal's existing course player, with core-api granting administrators **read-only** access. A new core-api helper `requireLearnerOrReviewer(course, enrolment, user)` returns `'learner'` for an enrolled student (as `requireEnrolment` does today), or `'reviewer'` for a user in the `admin` group when the course is waiting for review, published, taken down or archived (FR-007). It is used only by the procedures that read content:

- `course.view`;
- two new signed-in reads for the landing page, `course.reviewLanding` (the output of `course.publicView`, `PublicViewCourseOutputSchema`, built by the same code without its `published` check) and `course.reviewPreviewVideoUrl` (as `course.previewVideoUrl`, in the same dedicated signing function). `course.publicView` and `previewVideoUrl` are public operations with no Cognito authorizer, so they never see who calls them, and stay closed to unpublished courses (`course.ts:218`);
- `contentItem.videoUrl` and `contentItem.fileUrl` (the dedicated signing functions, `common/constructs/src/app/apis/core-api.ts:66-68`);
- `quiz.view`;
- `videoQuestion.view`: for a reviewer, in every reviewable state (today it returns nothing unless the course is `published`, `video-question.ts:137`, and `videoUrl`'s `questionCount` is 0 then, `content-item.ts:117-120`), shown as a learner sees them before answering;
- `transcript.search`;
- `announcement.list`;
- `discussion.listQuestions` and `discussion.thread`, through `helpers/discussion-access.ts`.

Several of these share their access helper with writes: `requireDiscussionAccess` serves every discussion procedure, ask, reply, vote, report, accept and removeOwn included (`discussion.ts:64-551`); `loadQuiz` serves `quiz.submitAttempt` (`quiz.ts:252`); `loadVideo` serves `videoQuestion.answer` (`video-question.ts:184`). Each gains an explicit `mode: 'read' | 'write'` parameter, defaulting to `'write'`, and only `'read'` accepts a reviewer. A write can't accept a reviewer by accident.

Every write is refused to a reviewer exactly as to a user who isn't enrolled: `contentItem.complete` and `saveVideoPosition`, `quiz.submitAttempt`, `videoQuestion.answer`, `assignment.uploadUrl` and `submit`, every discussion write, `review.post`, `edit` and `delete`, `course.enrol`, `unenrol` and `dismissFirstLessonPrompt`, and `payment.checkout`. The learner's own reads are unchanged and **throw** for a reviewer (`requireEnrolment`, `enrolment.ts:48-57`): `course.myEnrolment`, `myLessonProgress`, `myItemCompletions`, `quiz.myAttempts`, `assignment.mySubmission`, `certificate.requirements`, `review.mine` and `payment.myOrder`. So the portal must not call them in reviewer mode.

On the portal side:
- `course.view` returns `viewer: 'learner' | 'reviewer'`.
- In reviewer mode the course routes (`learn/$courseId/index.tsx`, `home.tsx`, `lesson/$lessonId.tsx`, `start.tsx`) don't make any of the learner's own queries above. `/learn/<id>` shows the landing page from `course.reviewLanding`, with the price, and "Start reviewing" in place of Enrol or Buy. `/start` opens the course home, never the first-lesson flow.
- The player treats `reviewer` as read-only, exactly as it treats an archived course (`use-course-player.ts:265`), and shows a banner: "You're reviewing this course as an administrator. Nothing you do here is saved."
- The admin portal links to `/learn/<courseId>` on the student portal (the landing page), taken from the runtime config's portal URLs (`portals.StudentPortal`).

**Rationale**:

- The student player already renders every content type (video with captions and questions, text, quizzes, files, assignments) with the right media signing and CloudFront cookies. Rebuilding that in the admin portal would duplicate the largest UI in the product, and the reviewer would see something other than what learners see (SC-002).
- The group claim is already on `ctx.user.groups` in every API (`server-utils/src/trpc-middleware.ts:18, 51`), and administrators sign in to the student portal through the same user pool.
- Splitting read from write keeps the "nothing is recorded" rule structural: no write procedure accepts a reviewer at all.
- A plain draft (not submitted) stays closed to administrators, so instructors' unfinished work isn't open by default (spec Edge Cases).

**Alternatives considered**:

- A course reader in the admin portal backed by new admin-api procedures and admin media signing: rejected, for the duplication and parity reasons above.
- Enrolling the administrator, then removing the enrolment: rejected. It writes enrolments, activity and analytics, touches every invariant on enrolments, and leaves traces in instructor dashboards.
- The instructor portal's editor: rejected, because it shows the editing view, not what learners see.

## R-6: The per-stage setting

**Decision**: `courseReview: { required?: boolean }` on `StageConfig`, beside `captionTranslation` (`infra-config/src/stages.types.ts:543-569`). It has an env override `<STAGE>_COURSE_REVIEW_REQUIRED` (`env-overrides.ts:158-162`, `264-284` pattern), and a default of `true` in `infra/src/stacks/course-review-settings.ts`. It reaches the instructor-api router Lambda as a setting (`common/constructs/src/core/settings.ts:16`, `addSetting(fn, 'courseReview', 'Settings', ...)`, giving `DISCAVA_COURSE_REVIEW_SETTINGS_REQUIRED`). It is read with `readSetting` in `server-utils/src/course-review-settings.ts`, with `LOCAL_COURSE_REVIEW = { required: true }` in `local-dev.ts`. The instructor portal learns it from instructor-api's `course.view` (`reviewRequired`), as it learns caption translation from `course.captionLanguages` (`course-caption-languages.ts:44-69`).

**Rationale**:

- It follows the one precedent for a stage-level feature setting end to end.
- Only instructor-api decides between publish and submit. Approval, takedown and restore work regardless of the setting (FR-023), so admin-api doesn't need it.
- Required locally by default (clarification 5): local development and e2e run the production flow.

## R-7: Notifications to instructors

**Decision**: four types in `core-table/src/helpers/notification-types.ts`, all linking to the course editor in the instructor portal:

- `course_review.approved`
- `course_review.changes_requested`, with the feedback
- `course_review.taken_down`, with the reason
- `course_review.restored`

Each has `emailPolicy` on, with its own email preference. They are written with `notificationWrites` (`helpers/notification.ts:120-164`) for each of the course's instructors, inside the transition's transaction. The dedupe key is `${courseId}:${eventId}`. The feedback and reason go into the body as plain text. The email template already escapes title and body (`events/src/notifications/email-template.ts:31-34, 82-83`), and the in-app list renders text, not HTML (FR-025).

**Rationale**:

- The pattern of `reviewNotifications` (`helpers/review.ts:176-209`) and `submissionsReceivedNotificationWrites` (`helpers/assignment-grading.ts:309-341`).
- Notifying inside the transaction means a decision can't happen without its notification.
- The instructors are read when the decision is made (spec Edge Cases).

**Not built** (clarification 4): no administrator-audience type. Administrators are known only to Cognito groups (`entities/user.ts:8-9`). Nothing in the code lists a group's members, and the local OIDC server has nothing to list. The notification settings page also lists every registered type to every user (`core-api/src/procedures/notification.ts:62-66`), so an admin-only type would show to students. Both are a design of their own and become a follow-up issue.

**Follow-up (#1722)**: administrators are told of a new submission by email only, at the addresses in the stage's `courseReview.notifyEmails` (env override `<STAGE>_COURSE_REVIEW_NOTIFY_EMAILS`, comma separated). A `course-review-notification` stream feature reacts to the INSERT of a `courseReviewQueueEntry` and sends one email per address from the stage's notifications sender. It reads the course, so a submission already decided or withdrawn sends nothing. With no addresses or no sender, nothing is sent and the admin home count remains the only signal. Delivery is at-least-once, so a redelivered record can send a second email.

## R-8: Administrators listing and opening courses

**Decision**: admin-api gains a `course` router.

- `course.list({ state, cursor, limit })`: waiting courses from the queue partition (R-3). Published, archived and draft courses from `course.byStatus`. Taken-down courses from `course.byStatus('archived')`, with a filter on `takedown` (a key query with a filter, never a scan).
- `course.get({ courseId })`: the course, its state, instructors' names, price, counts of visible modules, lessons and items, the last change, and the full review history.
- `course.queueSummary()`: count and oldest `submittedAt`.

Admin-api also exposes the transitions: `course.approve`, `course.requestChanges`, `course.takeDown` and `course.restore`. Opening a course "from its link or ID" (FR-013) means parsing a pasted student or instructor portal URL, or a bare UUID, in the admin portal, then calling `course.get`.

**Rationale**: the course IDs are UUIDv7 (`course.ts:56`), so `byStatus`'s sort key is creation order, giving newest first when read backwards. The archived partition is small enough that filtering it for takedowns doesn't need its own index. Title search is a follow-up (spec Assumptions): only published courses are in the search index.

## R-9: e2e and seed scripts that publish

**Decision**: with review required locally, every e2e helper and seed path that publishes goes through review. The changes:

- `createPublishedCourseViaApi` (`e2e/src/helpers/api.ts:235`, publish at 283) submits as the instructor, then approves as a fresh administrator from `apiUser(name, ['admin'])`.
- The UI helper `publishCourse` (`e2e/src/helpers/instructor-portal.ts:103-110`) submits in the instructor portal and approves through the admin API.
- The other API publishers (`helpers/assignment.ts:51`, `certificate.ts:203`, `payment.ts:55`, and the remaining direct `course.publish.mutate` calls, 18 in all) are changed to one new helper, `publishThroughReview(clients, courseId)`.
- `seed-local-courses.ts` does the same.
- The deploy tool `tooling/deploy/src/learning/my-learning-load.ts:76-87`, which writes published courses directly, also writes a `published` review event through the core-table helper, so the new invariant holds on the courses it seeds.

This changes what those helpers do: the behaviour each scenario tests is unchanged, but the way a course gets published is. The task that changes them names it, as constitution IV requires.

**Rationale**: the alternative, review off locally, would leave the main flow untested in e2e and differ from production (clarification 5).

## R-10: Invariants

New, in `core-table/src/helpers/invariants/course-review.ts`:

1. **`course-review-queue-matches-course`**: a queue entry exists exactly for each course with `submittedForReviewAt`, with the same timestamp.
2. **`course-review-state-valid`**:
   - `submittedForReviewAt` only on a `draft`, or on an `archived` course with `takedown`;
   - `takedown` only on an `archived` course, with `priorStatus` `published` or `archived`;
   - a waiting course has no `publishedAt` unless it was taken down.
3. **`course-published-has-approval`**: every `published` course has a publishing event (`approved`, `restored` or `published`), and its latest `taken_down`, if any, is followed by a later `approved` or `restored`. This is SC-001. A restore to archived counts as lifting the takedown, so the instructor's later restore from archive, which writes no event, keeps the invariant.
4. **`course-review-event-actor`**: `approved`, `changes_requested`, `taken_down` and `restored` events have `actorRole: 'admin'`. `submitted` and `withdrawn` have `instructor`. `published` has `instructor` or `system` (a backfill or a seeded load course).

Each has a breaking test. The table snapshot gains `courseReviewEvents` and `courseReviewQueueEntries` (`invariants/snapshot.ts:62, 601`).

**Existing data**: courses published before the feature have no event. Constitution VII: fix the data rather than exempt it. A tooling script, `backfill-course-review-events`, writes a `published` event for every published course without one. It runs on local data and deployed stages (a **(human)** task), alongside the e2e invariant fixture, which only fails on violations a scenario added (`helpers/table-invariants.ts:29-62`).

## R-11: Admin portal structure

**Decision**:

- New routes `/courses` (a list, with a state picker in the URL, the queue as default), `/courses/$courseId` (summary, history, actions) and a "Course review" card on the home page with the queue summary.
- Following `reviews-screen.tsx`: `useInfiniteQuery` with "Show more", the state in the URL search params via `routes/-search.ts`, and mutations that invalidate `trpc.course.pathFilter()`.
- Request changes and Take down open a dialog with a required text area (1 to 5,000 characters, with a counter). Approve and Restore use a confirming dialog.
- The nav gains "Courses" (`components/app-layout.tsx:14-20`).

## R-12: Where instructors' course lists get the review state

**Decision**: the lists that show a course's badge gain `reviewState` (the state only, never the feedback or takedown reason):
- core-api `course.listByInstructor`, which My Courses and the instructor home use, and whose `CourseSchema` output strips unknown attributes (`core-api/src/schema/course.ts:13-26`);
- instructor-api `analytics.courseSummaries`, which the dashboard uses.

`listByInstructor` is open to any signed-in user, which is why only the state goes in it. The badge maps become exhaustive over the state (contracts/portals-ui.md).

## R-13: Generators

No new project or Lambda. The admin-api `course` router, core-table entities and helpers, the instructor-api procedures and the portal routes are code in existing projects, with no generator (constitution II). T001 confirms with the `nx-plugin-for-aws` MCP server that none applies.
