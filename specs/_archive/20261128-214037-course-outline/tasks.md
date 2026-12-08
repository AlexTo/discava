---

description: "Task list for a precomputed course outline and paged My Learning"
---

# Tasks: A Precomputed Course Outline, So My Learning Costs the Same for Any Number of Courses

**Input**: Design documents from `/specs/_archive/20261128-214037-course-outline/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: The Discava constitution (principle IV) requires them, so they are included:
- unit tests for the outline builder, the card functions, the rebuild, the stream filter, the handler, the procedure and the cursor;
- a new invariant with breaking tests;
- component tests for the two portal screens;
- an extended and a new `packages/e2e` scenario, and one concurrency test.

Write each task's tests first and see them fail. Never weaken an existing test to make it pass. Where a task changes behaviour an existing test pins (the `myEnrolments` input and output, the home page's query), the task names the change.

**Who runs what**: an automated agent implements these tasks without `pnpm dev` or Docker. It runs unit and component tests, lint, typecheck, `build` and `synth` locally.
- Whenever a task changes which code writes the core table, it also runs `pnpm nx run @discava/tooling-agent:entity-writers` and commits the regenerated `packages/databases/core-table/entity-writers.json`, or the `Invariant coverage` PR check fails.
- The e2e scenarios and concurrency test are written by the agent but run on PR CI (`pr-checks.yml`'s `E2E tests` job).
- Tasks marked **(human)** need a running local stack, a deployed stage or people. A reviewer does them before merge.

**Organization**: Six phases.
- Phases 1 to 3 are one agent PR, because the issue tooling groups everything up to the first user-story phase. It is the MVP: outlines exist, stay current and feed today's cards.
- Phases 4, 5 and 6 are one PR each, merged in order. Each leaves `main` green and working.
- Story labels: US1 a learner with many courses gets a fast, paged My Learning (P1); US2 cards stay accurate and follow the instructor's changes (P1); US3 the cost per page stays flat, and upgraded deployments get outlines (P2).
- US2 comes before US1 because paging (US1) relies on cards built from outlines (US2).
- Paths are relative to the repository root. Every PR says "Part of #1272", and only the last one closes it.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: which user story the task serves (US1 to US3)
- **(human)**: needs a running local stack, a deployed stage or people; not done by the agent

---

## Phase 1: Setup

**Goal**: confirm how the new handler is scaffolded.

- [x] T001 Confirm with the `nx-plugin-for-aws` MCP server (`list-generators`, `generator-guide`) that the `ts#lambda-function` generator is the way to add the `course-outline` handler to `packages/events` (constitution II), as the other handlers in `packages/events/project.json` were added, and record the command in the PR description. If the generator writes a CDK construct the StreamRouter doesn't use, follow the pattern of `transcript-indexing` (`packages/infra/src/stacks/stream-router-stack.ts`) and say so.

---

## Phase 2: Foundational: the outline in core-table

**Goal**: core-table can build, store, compare and check a course's outline, and turn an outline into today's card fields. Nothing writes outlines yet.

- [x] T002 Test first, then add the `courseOutline` entity in `packages/databases/core-table/src/entities/course-outline.ts` per data-model.md: `courseId`, the `modules` list of `{ moduleId, title, lessons: [{ lessonId, title, itemIds }] }`, `builtAt`; primary index with `pk` `courseId` and an empty `sk`; **not** in the `curriculum` collection. Export it from `entities/index.ts` and add it to `service.ts`. Tests: the rendered keys; `coreTable.collections.curriculum({ courseId })` and `loadCurriculum` don't return it with an outline stored in the same partition.
- [x] T003 Test first, then add `buildCourseOutline(curriculum)`, `nextLessonFrom`, `newItemCountFrom` and `hasCompletedLesson` to `packages/databases/core-table/src/helpers/course-outline.ts` per data-model.md, using `filterEffectivelyVisible`, and export them from the package index. Tests:
  - order by module then lesson `order`, and items by `order`;
  - hidden or archived modules, lessons and items left out, and the descendants of a hidden module left out;
  - a visible lesson with no visible items kept;
  - an empty curriculum gives `[]`;
  - `moduleIndex` counts visible modules only, including a visible module whose lessons are all hidden (kept with `lessons: []`), as `my-enrolments.ts:101-110` does today;
  - `nextLessonFrom` returns null when every lesson is completed;
  - `newItemCountFrom` ignores completions of now-hidden items;
  - **parity**: for 200 generated curricula and completion sets (seeded random), `nextLessonFrom` and `newItemCountFrom` on the built outline equal the algorithm in today's `my-enrolments.ts:96-134`, copied into the test as the oracle (spec SC-003). The generator must produce visible modules with only hidden lessons, visible lessons with no visible items, and completions of hidden items.
- [x] T004 Test first, then add `rebuildCourseOutline(coreTable, courseId, { now })` to `packages/databases/core-table/src/helpers/course-outline.ts` and `CourseOutlineTooLargeError` to `helpers/errors.ts`, per research R-3 and R-4. The function:
  1. reads the course and its modules, lessons and items (consistent, all pages, projected to `moduleId`, `lessonId`, `contentItemId`, `title`, `order`, `visibility`, `archivedAt`);
  2. builds the outline;
  3. puts it only if it differs from the stored one;
  4. reads again, and runs another round if the build changed;
  5. throws after 3 rounds.

  It deletes the outline when the course doesn't exist, and throws `CourseOutlineTooLargeError` over 380 KB encoded. Tests:
  - first build writes;
  - an unchanged build writes nothing;
  - a change landing between the write and the re-read makes a second round write the newer outline;
  - 3 rounds each seeing a change throw;
  - a missing course deletes the outline;
  - a generated course of 1,500 lessons with 200-character titles throws the size error;
  - the spec's large course (20 modules, 100 lessons, 500 items, 200-character titles) stays under 60 KB;
  - only the five curriculum and outline reads are made, all with consistent reads, and no enrolment or student record is read, so the work doesn't grow with enrolments (spec FR-009).
- [x] T005 Test first, then add the invariant `course-outline-matches-curriculum` in `packages/databases/core-table/src/helpers/invariants/course-outline.ts` per research R-8 and data-model.md. Add `courseOutlines` to `TableSnapshot` and `SNAPSHOT_ENTITIES` in `snapshot.ts`, and the check to `CHECKS` in `index.ts`. Breaking tests in `course-outline.test.ts`, each from `consistentTable()`:
  - a course with no outline;
  - two outlines for one course;
  - an outline whose course is missing;
  - an outline missing a newly visible lesson;
  - one still listing a hidden item;
  - one with two lessons in the wrong order;
  - one with a stale lesson title.

  Also show that an empty table, and a course with an empty curriculum and `modules: []`, pass.

  The existing invariant tests compare the exact list of reported rules and edit the curriculum (for example `invariants/curriculum.test.ts:118-150`). So make the fixture's `checkTableInvariants` (`invariants/test-fixture.ts`) rebuild `courseOutlines` with `buildCourseOutline` from the table being checked before it runs the checks, as the analytics checks' fixture does for their aggregates. Every existing invariant test then passes unchanged. Write the new rule's breaking tests against the real `checkAllInvariants` on a table whose outlines are set by hand. Name this fixture change in the PR description. Then run `entity-writers` and commit the regenerated `entity-writers.json`.

---

## Phase 3: User Story 2 - Cards built from outlines that follow the instructor's changes (Priority: P1) 🎯 MVP

**PR title** (Phases 1 to 3): `feat(learning): a course outline kept current from the stream, read by My Learning`

**Goal**: every course has an outline that follows its curriculum within a minute, and `myEnrolments` builds today's cards from outlines instead of reading every course's curriculum. Its input and output are unchanged in this phase.

**Independent test**: as an instructor, publish, rename, reorder and hide lessons and add items to a completed lesson. Within a minute the learner's card shows each change. The invariant holds after every e2e test (spec US2).

- [x] T006 [US2] Test first, then add `packages/databases/core-table/src/helpers/course-outline-stream.ts`, per research R-5:
  - `COURSE_OUTLINE_STREAM_FILTERS`: INSERT, MODIFY and REMOVE of `module`, `lesson` and `contentItem`; INSERT of `course`;
  - `matchesCourseOutlineStreamFilters`;
  - `changesCourseOutline(record)`, taking the record as the feature's handler receives it: the parsed stream record with `NewImage` and `OldImage` unmarshalled to plain values, as `progress-recalculation.ts:52-63` reads them. It returns:
    - true for an INSERT or REMOVE of a `course`;
    - true for an INSERT or REMOVE of a module, lesson or item that was shown (`visibility === 'visible'` and no `archivedAt`), and false for one that wasn't (new records in a published course start hidden, `instructor-api/src/helpers/curriculum-guards.ts:21-26`);
    - for a MODIFY, true when the old and new values differ in `visibility`, `archivedAt` or `order`, or in `title` for a module or lesson. Values are compared, never references.

  Register `course-outline` in `STREAM_FEATURES` in `stream-features.ts` (handler `course-outline`, batch `{ maxRecords: 100, windowSeconds: 5 }`, `maxReceiveCount: 5`, `maxConcurrency: 2`) and its matcher in `MATCHERS`. Tests in `course-outline-stream.test.ts` and `stream-features.test.ts`:
  - each filtered record reaches `course-outline`;
  - a `course` MODIFY doesn't;
  - an item MODIFY changing only `body`, `captionTracks` or `studentActivityCount` makes `changesCourseOutline` false;
  - a lesson MODIFY changing only `order` (1 to 2), and one removing `archivedAt`, make it true;
  - an INSERT of a hidden lesson makes it false, and of a visible one true;
  - a `courseOutline` INSERT, MODIFY or REMOVE reaches no feature at all.
- [x] T007 [US2] Test first, then add the handler `packages/events/src/learning/course-outline.ts` with the generator (T001): for an SQS batch of stream records, keep those for which `changesCourseOutline` is true, collect their distinct `courseId`s, and run `rebuildCourseOutline` for each. If any rebuild fails, finish the others and then throw, so the whole batch is retried, as `progress-recalculation` does (`progress-recalculation.ts:209-233`). Handlers receive parsed stream records, not SQS message IDs (`events/src/router/sqs-stream-records.ts`), and the local runner deletes every message when a handler returns (`events/src/local/feature-runner.ts:95-123`), so partial-failure responses aren't available. Rebuilds are idempotent, so retrying a whole batch is safe. Add it to `packages/events/src/router/handlers.ts` and `rolldown.config.ts`, and add `packages/events/src/local/course-outline-feature.test.ts` asserting that the local runner routes a lesson MODIFY to it. Tests:
  - five records for two courses rebuild each course once;
  - a batch of non-structural changes rebuilds nothing;
  - one course's failure still rebuilds the others, then rejects the batch;
  - `CourseOutlineTooLargeError` rejects the batch.
- [x] T008 [US2] Test first, then add `createCourseOutlineLambda(coreTable)` to `packages/infra/src/stacks/stream-router-stack.ts` and the `'course-outline'` entry in its handlers map: following `createAnalyticsUpdateLambda` (`grantReadWriteData` on the core table and `bindSettings`), with the StreamRouter's queue, failure queue and alarm. Extend the stack test: the function, its event source mapping with `maxConcurrency` 2, the failure queue and its alarm exist, and the function's policy grants no other table or bucket. Run `synth` and checkov.
- [x] T009 [P] [US2] Test first, then add `packages/tooling/deploy/src/learning/rebuild-course-outlines.ts` and its `rebuild-course-outlines` target in `packages/tooling/deploy/project.json`, per research R-9. It works like `rebuild-analytics`: given course IDs, it rebuilds those; with none, it scans the `course` entity (tooling only) and rebuilds each, 5 at a time, printing `[rebuild-course-outlines] Rebuilt <courseId>` and a final count. It targets local data unless `DISCAVA_DYNAMODB_CORE_TABLE_TABLE_NAME` is set. Tests for its argument parsing (`args.test.ts`), and for the loop over a fake table: every course is rebuilt once, and one course failing is reported and doesn't stop the rest. The process exits non-zero if any course failed. In the same PR, add the script to DEVELOPMENT.md's "Running Discava Locally" beside `rebuild-analytics`, and add the upgrade step to `docs/src/content/docs/en/deploy/from-your-machine.mdx` beside `reindex-transcripts`: after deploying this version to a stage that already has courses, run it once with the stage's table, and say what a card without an outline shows until then.
- [x] T010 [US2] Test first, then change `packages/apis/core-api/src/procedures/my-enrolments.ts` to build cards from outlines, keeping its input and output unchanged:
  - read the enrolments;
  - batch-get the courses and outlines (`course.get([...])`, `courseOutline.get([...])`, in chunks of at most 100 keys). Nothing in the repo uses ElectroDB's batch get yet: match results to cards by `courseId`, not by position; retry the `unprocessed` keys it returns up to 3 times with backoff; and throw if any remain, so no card silently loses its course or outline. Put this in a small helper beside the procedure;
  - per course, `progress.query.primary({ userId, courseId })`, plus `itemCompletion` only when `hasCompletedLesson`, with at most 24 courses at a time;
  - fill `nextLesson` and `newItemCount` with `nextLessonFrom` and `newItemCountFrom`.

  A missing outline gives `nextLesson: null` and `newItemCount: 0`. Update `my-enrolments.test.ts`. Its existing cases keep their expected outputs, and their fake table gains outlines built with `buildCourseOutline` from the same curriculum, so the outputs must not change. Add cases:
  - a missing outline;
  - a batch get whose first call returns some keys as `unprocessed` still yields every card, and keys that stay unprocessed fail the request;
  - results returned out of order land on the right cards;
  - no `module`, `lesson` or `contentItem` query is ever made;
  - 94 enrolments complete with at most 24 reads in flight at once (the #1130 case).
- [x] T011 [US2] Extend `packages/e2e/src/scenarios/my-learning.e2e.ts` (read `packages/e2e/README.md` first) with a learner who completed lessons 1 and 2 of a course. As the instructor, create a new lesson (it is appended at the end and starts hidden in a published course), publish it, and reorder it to sit between lessons 2 and 3. Then rename the next lesson's module, then hide the next lesson. After each change, reload My Learning until the card shows it, within 60 s, polling and never with a fixed sleep. Then, with the course completed, create two items in a completed lesson and publish them, and wait for "2 new items" and "See what's new". Add `screenshot()` of the card after each change.
- [x] T012 [P] [US2] Add `packages/e2e/src/concurrency/course-outline.e2e.ts`: two instructors of one course (the second added with the e2e helper `addCourseInstructor`, `e2e/src/helpers/api.ts`), at the same moment, publish two new lessons and reorder the existing ones. After the stream settles, the invariant fixture passes (outline matches curriculum) and the learner's card names the lesson that is next in the final order (spec FR-011).
- [x] T013 [US2] (human) Run quickstart.md "Local stack" steps 1 to 4 on a local stack and record the result in the PR. Steps 1 to 3 pass locally (2026-12-01): Bob's two cards show the next lesson; after Alice published a lesson after his and renamed the module, his card named both 1.6 s later. Left: step 4 as written (reset, seed, `rebuild-course-outlines` with no ids). On a shared stack it was only checked on three courses: deleted outlines are flagged by `course-outline-matches-curriculum` and rebuilt with one line per course, and the check passes again. Agent-checked on `discava-development` 2026-12-06, steps 1 to 4: on two new courses the card showed the next lesson within 9 s of a completion; after Alice published a lesson after the completed one and renamed the module (1.2 s), renamed the lesson (11 s), reordered (0.6 s), hid a lesson (4.8 s) and published it again (14.4 s), the card and the signed-in home's "Up next" were right each time; a new first module is picked up as next. Paging: 128 in progress over 10 "Show more" clicks with no duplicates and counts matching. Step 4 on the stage instead of a reset: `course-outline-matches-curriculum` had 0 violations over 409 courses, `rebuild-course-outlines` with no ids rebuilt 410 with 0 failures in 2.9 s, and the check still had 0 violations after.
- [x] T027 [US2] (human) Once the Phases 1 to 3 PR is deployed to `discava-development`, run `rebuild-course-outlines` against the stage's table (quickstart.md "Deployed stage" step 1). Until then the stage's cards show no next lesson. Done 2026-11-30: 520 courses rebuilt (370 real, 150 load seed), 0 failed. A repeat run during the load seed's stream backlog had 12 transient DynamoDB throttling or 500 failures, which a rerun of those ids rebuilt. Every course on the stage has an outline (520/520 with the seed, 370/370 after cleanup).

---

## Phase 4: User Story 1 - A fast, paged My Learning and home page for any number of courses (Priority: P1)

**PR title**: `feat(student-portal): page My Learning by tab, with exact counts and Show more`

**Goal**: My Learning and the home page load one page of cards, with exact tab counts and "Show more", per contracts/core-api-my-enrolments.md and contracts/student-portal-ui.md.

**Independent test**: a learner with 13 courses in progress sees 12 cards, "In progress (13)" and "Show more". Choosing it adds the 13th card, and the button goes away. The home page shows the course last active in plus three others, and leaves every enrolled course out of "Courses to start" (spec US1).

- [x] T014 [US1] Test first, then add `packages/apis/core-api/src/helpers/enrolment-cursor.ts`: `encodeEnrolmentCursor({ recency, courseId })` and `decodeEnrolmentCursor(cursor)` (base64url JSON `{ r, c }`; anything else throws `TRPCError` `BAD_REQUEST` "Invalid cursor"), and `compareByRecency` (recency descending, then `courseId` ascending). Tests: a round trip; malformed base64, JSON or fields rejected; the ordering, including ties on recency.
- [x] T015 [US1] Test first, then change the `myEnrolments` input and output in `packages/apis/core-api/src/schema/enrolment.ts`, and the procedure, per contracts/core-api-my-enrolments.md:
  - input `{ status, cursor?, limit }`;
  - output `{ items, nextCursor, counts, enrolledCourseIds }`;
  - sort with `compareByRecency`, count per status, and start after the cursor;
  - build only the page's cards, reading further enrolments in batches of `limit` when a course is missing or a draft.

  The existing tests asserting the empty input and `{ items }` output change to the new contract; name this in the PR description. New cases:
  - the first, middle and last pages of 30 enrolments;
  - counts that include enrolments not on the page;
  - `enrolledCourseIds` excludes dropped enrolments;
  - an invalid cursor;
  - `limit` 25 rejected;
  - a draft course skipped with the page still filled;
  - an enrolment whose `lastActivityAt` changes between pages doesn't appear twice.
- [x] T016 [P] [US1] Test first, then change `packages/websites/student-portal/src/routes/-components/signed-in-home.tsx` to call `course.myEnrolments({ status: 'active', limit: 4 })`, and to leave out every ID in `enrolledCourseIds` from "Courses to start", per contracts/student-portal-ui.md. Tests (`renderWithCoreApi`):
  - the hero and three others from one call with that input;
  - a published course that is enrolled but not among the four is left out of "Courses to start";
  - the loading, empty and error states are unchanged.
- [x] T017 [US1] Test first, then change `packages/websites/student-portal/src/routes/my-learning/index.tsx` to one infinite query per tab, per contracts/student-portal-ui.md:
  - tab counts from `counts`;
  - the Completed tab's first page loads on first open;
  - "Show more" while `nextCursor` isn't null, disabled with "Loading…" while it runs;
  - the `ErrorAlert` with retry under the cards on failure, keeping the cards shown;
  - appended cards de-duplicated by `courseId`;
  - certificates joined as today.

  Tests:
  - counts shown before all cards load;
  - Show more appends and then disappears;
  - a duplicate `courseId` in a later page is not shown twice;
  - a failed page keeps earlier cards and retries;
  - the Completed tab doesn't load until opened.
- [x] T018 [US1] Update `packages/e2e/src/scenarios/router.e2e.ts` and `router-failure.e2e.ts` to call `course.myEnrolments` with the new input (`{ status: 'active' }`, or `'completed'` where they read a completed enrolment) and read `items` as before. No assertion changes. Name this in the PR description.
- [x] T019 [US1] Add `packages/e2e/src/scenarios/my-learning-paging.e2e.ts` (read `packages/e2e/README.md` first). A new instructor publishes 14 one-lesson courses through the API helpers, and a new learner enrols in all 14, completing the lesson of one. Then:
  - My Learning shows "In progress (13)", "Completed (1)" and 12 cards with "Show more";
  - choosing it shows the 13th in-progress card once, and the button goes away;
  - the home page shows "Welcome back" with the most recently active course and three others;
  - "Courses to start" contains none of the 14.

  Add `screenshot()` at desktop and phone width, before and after Show more.

---

## Phase 5: User Story 3 - The cost per page stays flat, and upgraded deployments get outlines (Priority: P2)

**PR title**: `test(learning): pin My Learning's reads per page, and seed a deployed load check`

**Goal**: automated proof that a page's reads don't grow with enrolments or course size, a script to seed the deployed load check, and the upgrade step documented.

**Independent test**: the read-count test passes for 12 and 150 enrolments and for 20- and 500-item courses. On `discava-development`, the backfill builds every outline, and the seeded learner's pages load in under 3 s (spec US3, SC-001, SC-002, SC-005).

- [x] T020 [US3] Test first, in `packages/apis/core-api/src/procedures/my-enrolments.test.ts`: a fake table that records every request and the stored size of every item it returns. It asserts that the first page for 12 and for 150 enrolments of equal courses makes the same requests apart from A1's pages. The bytes returned by A2 to A5 for courses of 20 and of 500 items (4 KB bodies) differ only by the outlines' sizes, under 10% of the 500-item course's curriculum size (spec SC-002, FR-008).
- [x] T021 [P] [US3] Test first, then add `packages/tooling/deploy/src/learning/seed-my-learning-load.ts` and its `seed-my-learning-load` target, per research R-10:
  - `--user <sub>` and `--clean`; the table comes from `DISCAVA_DYNAMODB_CORE_TABLE_TABLE_NAME` with AWS credentials in the environment, as for `rebuild-analytics`, and the script refuses to run without it, or when the table name contains `production`;
  - it writes 150 published courses (ID prefix `load-`) of 20 modules, 100 lessons and 500 text items with 4 KB bodies, plus a `courseInstructor` for a seeded instructor;
  - it writes enrolments for the user, with `lastActivityAt` spread over 150 days, and for 30 of them every item completion and lesson progress record of a completed course, with `progressPercent` 100 and `completedAt`, so `progress-matches-completions` and the other invariants still hold on the stage;
  - it then runs `rebuildCourseOutline` for each course;
  - `--clean` deletes everything with the prefix and the user's enrolments, completions and progress in those courses.

  The seeded courses are published, so search indexing adds them to the stage's public catalogue until `--clean` removes them; say so in the script's usage text. Tests for argument parsing and the refusals, that a seed passes `checkAllInvariants` on a fake table, and that `--clean` removes exactly what a seed wrote.

  The script writes curriculum, enrolment, completion and progress records directly from `tooling-deploy`, so the `Invariant coverage` PR check reports new writing packages. It is a load-test seeder for a development stage, run by hand and covered by the existing invariants, so the PR asks a maintainer for the `no-new-invariant` label and says why. Seeding 75,000 items through the APIs would take hours (research R-10).
- [x] T022 [US3] Add `seed-my-learning-load` to DEVELOPMENT.md beside `rebuild-course-outlines` (added in T009): what it seeds, that it needs a development stage's table, the catalogue side effect, and `--clean`.
- [x] T023 [US3] (human) On `discava-development`, run quickstart.md "Deployed stage" steps 1 to 5. Record in the PR the backfill's count, and the median, p95 and maximum load times of My Learning and the home page over 100 loads each (SC-001), then clean up. Done 2026-11-30. Backfill: 520 courses rebuilt, 0 failed after one retry. 100 loads each, first card: My Learning median 989 ms, p95 1,199 ms, max 1,408 ms; home median 879 ms, p95 1,066 ms, max 1,285 ms. No load reached 3 s across 600 loads (slowest 2,026 ms), no 5xx, no error alert. Show more: 120 in progress and 30 completed, 150 unique. `course-outline` failure queue empty and alarm OK. Cleaned up. The shipped seeder fails on throttling, both seeding and `--clean`; both needed a backoff wrapper (follow-up). `--clean` leaves the analytics rows the stream writes for the seeded courses (deleted by hand).

---

## Phase 6: Polish & Cross-Cutting Concerns

**PR title**: `docs(learning): the course outline and paged My Learning in the design pages`

**Goal**: the design pages describe how the feature works today.

- [x] T024 Update `docs/src/content/docs/en/design/progress-and-completion.mdx`, "Reading progress":
  - the outline: what it holds and where it lives;
  - how the `course-outline` feature keeps it current, the one-minute freshness, and what a card shows without one;
  - `myEnrolments`' paging, counts and reads;
  - the invariant;
  - the rebuild script.

  Add this spec to its "Spec" lines, and the design page to `spec.md`'s "Design page" line if it changed.
- [x] T025 [P] Add `course-outline` to the features table and diagram in `docs/src/content/docs/en/design/stream-event-router.mdx`: its queue, failure queue, filter, and what its handler skips.
- [x] T026 Run `pnpm nx affected --target build` and `pnpm nx run @discava/tooling-agent:validate-tasks`, tick every finished task in this file, and close #1272 from this PR.

---

## Dependencies and order

- Phases 1 to 3 (T001 to T013, and T027) are one PR and block everything else. Inside it: T002 to T005 (core-table) come before T006 to T010; T009 and T012 can run beside the others ([P]).
- Phase 4 (T014 to T019) needs Phases 1 to 3.
- Phase 5 (T020 to T023) needs Phase 4: T020 pins the paged procedure.
- Phase 6 (T024 to T026) needs Phases 4 and 5.
- Within a phase, tests come first, and tasks run in ID order except those marked [P].

## Parallel examples

- In the first PR: T009 (the rebuild script) beside T007 and T008 (handler and infrastructure), once T004 exists. T012 (concurrency) beside T011.
- In Phase 4: T016 (home page) beside T014 and T015 once the contract is fixed; T017 after T015.
- In Phase 5: T021 (seed script) beside T020.

## Implementation strategy

The MVP is Phases 1 to 3. Outlines exist, follow the curriculum, and feed today's cards, so My Learning stops reading every course's curriculum. The #1130 failure goes away for realistic data, though the response isn't paged yet. Phase 4 makes the page's cost independent of enrolments and keeps the tabs exact. Phase 5 proves the flat cost and measures it on a deployed stage. Phase 6 documents it. Each PR runs `pnpm nx affected --target build` before it is opened and stays within its phase's files.
