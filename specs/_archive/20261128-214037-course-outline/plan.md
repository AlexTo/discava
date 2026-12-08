# Implementation Plan: A Precomputed Course Outline, So My Learning Costs the Same for Any Number of Courses

**Branch**: `20261128-214037-course-outline` | **Date**: 2026-11-28 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/_archive/20261128-214037-course-outline/spec.md`

## Summary

Each course gets a `courseOutline` record in its own partition: its effectively visible modules and lessons in course order, with their titles and each lesson's visible item IDs. A new stream feature, `course-outline`, rebuilds it from the table after any structural change to the course's modules, lessons or items. It is the outline's only writer, through `rebuildCourseOutline` in core-table, and it re-reads the curriculum after writing so that concurrent rebuilds converge.

`course.myEnrolments` becomes a paged query per tab:
- it reads the student's enrolment list once, for order, tab counts and enrolled IDs;
- it batch-gets the course records and outlines of one page;
- it reads lesson progress, plus item completions only for courses with a completed lesson, for those courses alone.

It never reads a module, lesson or item again. The cost of a page no longer depends on how many courses the student has or how large they are. An invariant checks every outline against its curriculum after each e2e test, and a tooling script builds outlines for courses that already exist.

What the existing code showed that the spec could not:

1. **About 40 call sites write curriculum, and they share no core-table helper.** Most go through instructor-api helpers. Captions, transcode outcomes and some deletes are single writes. Updating the outline in each write would touch all of them, so it is rebuilt from the stream instead (R-2), with the clarified one-minute freshness.
2. **The stream already carries every curriculum change with its old and new images.** `progress-recalculation` uses them. The new feature filters the same way and skips changes that can't affect the outline: bodies, captions, `studentActivityCount` (R-5).
3. **The card already handles "no next lesson"** by linking "Continue" to the course home (`course-progress-card.tsx:41-51`). A missing outline maps onto that, with no new UI state. The spec's clarification was amended to say so, and an edge case was corrected to match today's next-lesson rule.
4. **The home page uses the full list for "Courses to start"** (`signed-in-home.tsx:113`). Paging would break that, so the response carries `enrolledCourseIds` from the enrolment list it reads anyway (R-7).
5. **The single cross-course progress query grows with every lesson a student has ever touched.** It is replaced by one query per page course (R-6).

## Technical Context

**Language/Version**: TypeScript (Node 22 Lambdas, React 19 + Vite portals), pnpm/Nx monorepo

**Primary Dependencies**: tRPC + zod, ElectroDB (`@discava/core-table`), TanStack Router/Query (`useInfiniteQuery`), shadcn. No new dependency

**Storage**: the core table: new entity `courseOutline` (pk = `courseId`, fixed sk, outside the `curriculum` collection), no new index

**Testing**: vitest per project; core-table `helpers/invariants/` with breaking tests; student portal component tests; Playwright e2e in `packages/e2e`, including `src/concurrency/`; construct and stack tests with `synth`/checkov

**Target Platform**: AWS Lambda + API Gateway + DynamoDB Streams through the existing StreamRouter (SQS per feature); `pnpm dev` with the local event runner

**Project Type**: web application: serverless backend + React portals

**Performance Goals**: first page of My Learning and the home page in under 3 s for 150 enrolments in 100-lesson, 500-item courses (SC-001). At most the enrolment list's pages + 2 + 2 × `limit` table requests per page (27 for the default page of 12 with one enrolment page), and no curriculum reads (R-6). Outline freshness within 60 s (SC-004)

**Constraints**: no scan in a user request; reads per page independent of enrolment count (apart from the enrolment list itself) and of item content size (FR-008); rebuild work independent of enrolment count (FR-009); outline under 380 KB (R-4); `pnpm dev` without AWS (FR-015)

**Scale/Scope**: one outline per course, at most about 55 KB for the spec's large course; one new stream feature and Lambda; one changed procedure; two portal screens; two tooling scripts

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design.*

| Principle | Result | Notes |
|-----------|--------|-------|
| I. AWS-native, serverless | Pass | DynamoDB, Streams, SQS and Lambda through the existing StreamRouter. Nothing new outside AWS |
| II. Generators first | Pass | The `course-outline` handler is made with the `ts#lambda-function` generator in `packages/events`, like every other handler there (`events/project.json` lists them). T001 confirms the generator with the MCP server. The entity, helpers and scripts are code in existing projects, with no generator |
| III. Everything runs locally | Pass | The local event runner builds its feature runners from `STREAM_FEATURES`, so registering the feature and adding it to `events/src/router/handlers.ts` runs it under `pnpm dev`. The rebuild script works on local data |
| IV. Layered tests | Pass, planned | Unit tests for the builder, card functions, rebuild rounds, handler, filter, procedure (parity and read bounds) and portal. A new invariant with breaking tests. Extended e2e `my-learning`, new `my-learning-paging` and `concurrency/course-outline`. Impact check below |
| V. Single-table via ElectroDB | Pass | One new entity in the core table, co-located with the course. Access patterns A1 to A8 in [data-model.md](./data-model.md): keys only, no new index, one scan in tooling (A8). The stream router's features are checked against the new entity |
| VI. Secure by default | Pass | No new public surface. `myEnrolments` stays signed-in, returning the caller's own enrolments. The new Lambda gets the StreamRouter's default construct settings and read/write on the table only |
| VII. Change freely before launch | Pass | The procedure's input and output change outright, and every caller is updated in the same PR. No read-time fallback that rebuilds a missing outline: existing data is fixed by the rebuild script |
| VIII. Repo conventions | Pass | `core-table/src/helpers/course-outline.ts`, `course-outline-stream.ts`, `invariants/course-outline.ts`; `events/src/learning/course-outline.ts`; text-only "Show more" button; e2e `screenshot()`s; docs in English |

No violations, so Complexity Tracking is empty.

**Impact check (constitution IV).** Shared records the feature writes, or reads in a new way:

| Record | Use | Existing invariants and tests that already cover it | What changes |
|--------|-----|------------------------------------------------------|--------------|
| `courseOutline` (new) | Written only by `rebuildCourseOutline`; read by `myEnrolments` (A3) | none yet | New `course-outline-matches-curriculum` with breaking tests; `snapshot.ts` and `SNAPSHOT_ENTITIES`; the invariant test fixture rebuilds outlines before checking, so existing tests that edit curriculum are unaffected; `entity-writers.json` regenerated |
| `module`, `lesson`, `contentItem` | Read by the rebuild (A6); no longer read by `myEnrolments`; writes unchanged | `curriculum-has-parents`, `sibling-order-unique`, `child-order-claimed`, `published-at-set`; `progress-stream` tests | None to their rules. The new invariant compares the outline with them. `stream-features.test.ts` gains the new feature's routing cases |
| `course` | Read by `myEnrolments` in a batch (A2) instead of one get per enrolment; its INSERT starts an outline | `course-has-instructor`, `enrolment-in-published-course` | None |
| `enrolment` | Read as today (A1), now also counted per status and paged in memory | `progress-matches-completions`, `completed-at-iff-completed`, `last-activity-at-current`, `enrolment-in-published-course` | None. Ordering by `lastActivityAt` relies on `last-activity-at-current`, which already holds it current |
| `progress` | Read per page course (A4) instead of across all courses | `progress-matches-completions` | None |
| `itemCompletion` | Read as today (A5) | `student-records-placed-with-item`, `progress-matches-completions` | None |
| Stream features (`STREAM_FEATURES`) | New `course-outline` feature; `courseOutline` records enter the stream | `stream-features.test.ts`, each feature's `*-stream` tests | New cases: `courseOutline` records reach no feature; curriculum and course records reach `course-outline` as the filter says |

The product code writes no counter, enrolment, completion, progress or curriculum record. The load-test seeder (`seed-my-learning-load`, tooling only, T021) writes curriculum, enrolments, completions and progress directly on a development stage. It writes them consistently so the existing invariants hold, and its PR asks for the `no-new-invariant` label, because `Invariant coverage` sees a new writing package.

## Design Decisions (detail in [research.md](./research.md))

1. **A `courseOutline` entity in the course's partition, outside the `curriculum` collection** (R-1).
2. **Rebuilt from the stream by one writer, not updated in each curriculum write** (R-2). Confirmed by the maintainer on 2026-11-29: outlines are updated asynchronously.
3. **Rounds with a re-read after writing**, as `syncItemTranscripts` does, so concurrent rebuilds converge (R-3).
4. **Only what learners see, in order, with item IDs per lesson**, under a 380 KB guard (R-4).
5. **The handler skips non-structural changes** by comparing old and new images (R-5).
6. **Bounded reads per page**: enrolment list, two batch gets, per-course progress and completions (R-6).
7. **A keyset cursor per tab, plus exact counts and enrolled IDs from the enrolment list** (R-7).
8. **An invariant compares every outline with its curriculum** (R-8). **A tooling script backfills** (R-9). **A seed script for the deployed load check** (R-10).

## Project Structure

### Documentation (this feature)

```text
specs/_archive/20261128-214037-course-outline/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── core-api-my-enrolments.md
│   └── student-portal-ui.md
├── checklists/
│   └── requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/
├── databases/core-table/src/
│   ├── entities/course-outline.ts                 # new (+ index.ts, service.ts)
│   └── helpers/
│       ├── course-outline.ts                      # buildCourseOutline, nextLessonFrom, newItemCountFrom, hasCompletedLesson, rebuildCourseOutline (+ test)
│       ├── course-outline-stream.ts               # filter and structural-change test (+ test)
│       ├── errors.ts                              # CourseOutlineTooLargeError
│       ├── stream-features.ts                     # course-outline registration (+ stream-features.test.ts)
│       └── invariants/course-outline.ts           # course-outline-matches-curriculum (+ breaking tests); snapshot.ts, index.ts
├── databases/core-table/entity-writers.json       # regenerated
├── events/
│   ├── project.json, rolldown.config.ts           # generator entry, bundle entry
│   └── src/
│       ├── learning/course-outline.ts             # handler: group by course, skip non-structural, rebuild (+ test)
│       ├── router/handlers.ts                     # 'course-outline'
│       └── local/course-outline-feature.test.ts   # local runner routes to it
├── infra/src/stacks/stream-router-stack.ts        # createCourseOutlineLambda, handlers map (+ test)
├── apis/core-api/src/
│   ├── procedures/my-enrolments.ts                # paged, outline-based (+ my-enrolments.test.ts)
│   ├── helpers/enrolment-cursor.ts                # encode/decode the keyset cursor (+ test)
│   └── schema/enrolment.ts                        # input and output per contract
├── websites/student-portal/src/
│   ├── routes/-components/signed-in-home.tsx      # status 'active', limit 4, enrolledCourseIds (+ test)
│   └── routes/my-learning/index.tsx               # infinite query per tab, counts, Show more (+ test)
├── tooling/deploy/src/
│   ├── learning/rebuild-course-outlines.ts        # backfill (+ args test); project.json target
│   └── learning/seed-my-learning-load.ts          # deployed load data, --clean, refuses production (+ args test); project.json target
├── e2e/src/
│   ├── scenarios/my-learning.e2e.ts               # instructor changes followed; new items
│   ├── scenarios/my-learning-paging.e2e.ts        # 13 courses: Show more, counts, no duplicates
│   ├── scenarios/router.e2e.ts, router-failure.e2e.ts  # new input
│   └── concurrency/course-outline.e2e.ts          # concurrent edits converge
docs/src/content/docs/en/
├── design/progress-and-completion.mdx             # "Reading progress": outline, rebuild, paging; spec link
├── design/stream-event-router.mdx                 # the new feature in the list
└── deploy/from-your-machine.mdx                   # run rebuild-course-outlines once after upgrading
DEVELOPMENT.md                                     # the two scripts under "Running Discava Locally"
```

**Structure Decision**: extend existing packages; no new project.
- The builder, card functions and the one writer are in core-table, because the handler, the procedure, the invariant and the tooling all use them.
- The handler is in `packages/events` under a new `learning/` folder, beside `progress/`.

## Risks

- **R1: Freshness is eventual.** A learner can see a card that is up to a minute old after an instructor's change. This matches progress today, and the spec accepts it. If it ever must be immediate, the core-table builder is what a same-write path would reuse (research R-2).
- **R2: A huge course hits the 380 KB guard.** At about 1,000 lessons with long titles, or about 8,000 items, the rebuild fails into the failure queue and its cards show no next lesson. The alarm makes it visible, and splitting the outline is the follow-up. No course in development data comes near it.
- **R3: Rebuild cost on large courses.** Each structural change reads the course's curriculum, billed by full item size (about 250 read units for 500 items with 4 KB bodies). Changes are rare instructor actions, and non-structural changes are skipped (R-5). A bulk import of a course rebuilds once per batch, not per record.
- **R4: Stream lag in e2e.** The fixture already polls until invariants hold. The scenarios that check instructor changes poll the page for up to 60 s, never sleeping a fixed time.
- **R5: Order changes while paging.** The keyset cursor and the client's de-duplication by `courseId` stop duplicates. A course whose activity changes mid-viewing moves only on the next visit, as the spec states.

## Complexity Tracking

*No constitution violations.*
