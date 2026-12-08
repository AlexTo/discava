# Research: A Precomputed Course Outline

**Feature**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md) | **Date**: 2026-11-28

What the code does today, from a read of `main` at `225ae64d`. Paths are relative to `packages/`.

- `apis/core-api/src/procedures/my-enrolments.ts`:
  - Reads every enrolment (`enrolment.query.byUser`, all pages) and every lesson `progress` record of the student across all courses (:35-42).
  - Then, for each enrolment that isn't dropped and all at once (`Promise.all`, :49), it makes four reads: `course.get`, and `module`, `lesson` and `contentItem` queries of the course with `pages: 'all'` (:54-89).
  - It also reads `itemCompletion` for any course with a completed lesson (:123-134).
  - Nothing is paged (`MyEnrolmentsInputSchema = z.object({}).optional()`, `apis/core-api/src/schema/enrolment.ts:62`).
- `attributes` becomes a DynamoDB `ProjectionExpression`. That trims the response but not the bill: a read is charged by the full size of every item it reads, and content items keep their `body` (text, quiz questions) on the record.
- Curriculum is written from about 40 call sites in instructor-api, plus `core-table` helpers (`studentActivityWrites`, `caption-tracks`, `course-catalogue`, `course-landing`, `certificate-criteria`) and the media handlers in `events/src/media/`.
  - Most instructor-api writes go through `writeUnderActiveAncestors`, `writeInActiveCourse`, `writeAtEnd`, `reorderChildren` or `hardDeleteCurriculumNode` (`apis/instructor-api/src/helpers/`), which are instructor-api helpers, not core-table ones.
  - Several writes are single (not transactional): captions, the transcode outcome and the reconciler, the video submit rollback, and `deletePermanently` of an item.
- `progress-recalculation` already reacts to curriculum changes through the stream:
  - Its filter (`databases/core-table/src/helpers/progress-stream.ts:26-42`) takes MODIFY and REMOVE of `module`, `lesson` and `contentItem`.
  - The handler then looks only at `visibility` and `archivedAt` changes (`events/src/progress/progress-recalculation.ts:53-63`).
  - It loads the course's curriculum with `loadCurriculum` (`databases/core-table/src/helpers/progress.ts:33-45`, the `curriculum` collection, all pages).
- Course `title` and `description` are set only by `course.create`. There is no rename procedure (`apis/instructor-api/src/router.ts:197-214`), and no course is ever deleted.
- IDs are UUIDs (`uuidv7()`, 36 characters). Module, lesson and item titles are at most 200 characters (`apis/instructor-api/src/schema/*.ts`).

## R-1: Where the outline lives

**Decision**: A new ElectroDB entity `courseOutline` in the core table, with `pk` = the course's partition (`courseId`) and a fixed sort key. It is **outside** the `curriculum` collection. There is one record per course.

**Rationale**:
- It sits in the course's partition like `enrolment` and `courseInstructor` (constitution V, co-location).
- My Learning reads it by key in a `BatchGetItem` alongside the course record (R-6), with no index.
- Keeping it out of the collection means `loadCurriculum` and the curriculum queries never read it, so no existing reader changes.

**Alternatives considered**:
- An attribute on the `course` record. The course record has many writers (price, landing, catalogue, certificate criteria, image), and the rebuild would contend with all of them on one item. Every reader of the course would also pay for the outline.
- An attribute on each `enrolment`. This is the write fan-out the issue rejects: one rename would rewrite the record of every student in the course (FR-009).
- A new table. Ruled out by constitution V.

## R-2: Rebuild after the change, not in the same write

**Decision** (confirmed by the maintainer on 2026-11-29): A new stream feature, `course-outline`, rebuilds a course's outline from the table after any change to its modules, lessons or content items. It is registered in `STREAM_FEATURES` with its own queue, failure queue and alarm, as every other feature is.

**Rationale**:
- One writer, one code path, one place to test. Updating the outline in each curriculum transaction would mean editing about 40 call sites, including the single (non-transactional) writes listed above. Every future curriculum write would also have to remember to do it, and a missed one would leave an outline silently wrong until the invariant caught it in e2e.
- A rebuild reads the course as it is, so it is correct by construction. It is idempotent and indifferent to order (R-3).
- Freshness matches the rest of the learner's view: `progressPercent`, lesson completion and certificates already trail a change by seconds through the same router. The spec's one-minute bound (FR-010) leaves room for batching (5-second window) and retries.
- The constitution's rule for data that spans records ("written through a shared `core-table` helper that every writer calls") holds. The outline has exactly one writer, `rebuildCourseOutline` in core-table, called by the handler and by the backfill. The invariant checks it (R-8).

**Alternatives considered**:
- Updating the outline in the same transaction as each write. It is always fresh, but it touches about 40 call sites, adds a read-modify-write of one hot item to every instructor edit, and can't cover the single writes without converting them to transactions. Rejected for this release. If freshness inside a minute ever matters, the core-table builder (R-4) is the piece a same-write path would reuse.
- Computing the outline on read and caching it in memory. It isn't shared across Lambda containers, still reads the full curriculum on a miss, and gets no invariant.

## R-3: Correct under concurrent and out-of-order changes

**Decision**: `rebuildCourseOutline(coreTable, courseId)` runs in rounds, the same pattern as `syncItemTranscripts` (`events/src/search/transcript-sync.ts`):
1. Read the curriculum with consistent reads and build the outline (R-4).
2. If it equals the stored outline, stop. Otherwise put it.
3. Read the curriculum again. If what it builds differs from what was just written, run another round. Give up after 3 rounds by throwing, so the message is retried and in the end goes to the failure queue (FR-013).

The handler groups a batch's records by `courseId` and rebuilds each course once. The feature runs with `maxConcurrency: 2`, the event source mapping's minimum.

**Rationale**:
- Two batches can rebuild one course at once, and the one that read the older state can write last.
- The re-read in step 3 makes the rebuild that finishes last see the newest state, so the stored outline always converges to the table (FR-011).
- No stream sequence numbers or version counters are needed. Adding a counter would mean touching every writer again (R-2).

**Alternatives considered**:
- A condition on the maximum `updatedAt` of the curriculum records. A deletion lowers the maximum, so a stale rebuild could pass the condition.
- Ordering per course with a FIFO queue. The router's queues are standard queues, and changing that affects every feature.

## R-4: What the outline holds, and its size

**Decision**: Only what learners can see, in course order, computed with the existing `filterEffectivelyVisible` (`databases/core-table/src/helpers/curriculum.ts:47-76`):

```text
modules: [{ moduleId, title, lessons: [{ lessonId, title, itemIds: [contentItemId, …] }] }]
```

- Modules are sorted by `order`, and lessons by `order` within their module, exactly as `my-enrolments.ts:101-110` does today.
- `itemIds` are the lesson's effectively visible content items.
- Hidden or archived modules, lessons and items are left out. A visible lesson with no visible items stays in, because today's next-lesson rule considers it (FR-001 parity).
- The builder lives in `databases/core-table/src/helpers/course-outline.ts`, beside two pure functions that replace the per-card code in `my-enrolments.ts`:
  - `nextLessonFrom(outline, completedLessonIds)` returns `{ lessonId, title, moduleTitle, moduleIndex }` or `null`.
  - `newItemCountFrom(outline, completedLessonIds, completedItemIds)`.

**Size**:
- A lesson entry is at most about 280 bytes (36-byte ID and up to 200 characters of title, plus overhead), and an item ID about 40 bytes.
- The spec's large course (100 lessons, 500 items, 20 modules) is about 28 KB + 20 KB + 5 KB, roughly 55 KB. That is far under DynamoDB's 400 KB item limit, and about 7 read units eventually consistent.
- The 400 KB ceiling is reached at about 1,000 lessons with 200-character titles, or about 8,000 items. Nothing in the API caps course size today.
- The builder therefore checks the encoded size. Above 380 KB it throws `CourseOutlineTooLargeError`, which goes to the failure queue and its alarm (FR-013). The course's cards then show no next lesson (FR-006), without failing the page.
- Splitting an outline across records is a follow-up if a real course ever gets close (plan risk R2).

**Alternatives considered**:
- Storing hidden records with flags. That makes the outline bigger and repeats `filterEffectivelyVisible` on every read.
- Storing per-lesson item counts instead of IDs. `newItemCount` must ignore completions of items that are now hidden (`my-enrolments.ts:129-133`), which needs the IDs.

## R-5: Which stream records start a rebuild

**Decision**:
- The filter (`course-outline-stream.ts`, beside `progress-stream.ts`) takes INSERT, MODIFY and REMOVE of `module`, `lesson` and `contentItem`, and INSERT of `course`.
- The handler skips a MODIFY that changes none of the attributes the outline depends on, by comparing the old and new images as `changesWhatStudentsSee` does:
  - for every curriculum entity: `visibility`, `archivedAt` and `order`;
  - for modules and lessons: also `title`.
- An INSERT of `course` writes the empty outline, so every course has one from creation (R-8).
- An INSERT or REMOVE of a module, lesson or item matters only if the record was shown. In a published course, new records start hidden (`instructor-api/src/helpers/curriculum-guards.ts:21-26`), so they don't start a rebuild until they're published. In a draft course they start visible, and the invariant covers drafts too.
- Records reach the handler parsed, with images unmarshalled to plain values, so the comparison is by value (tasks T006).

**Rationale**:
- Most curriculum writes don't change the outline: item bodies, quiz questions, captions, transcode status and `studentActivityCount` on every completion. Skipping them in the handler avoids reading the whole curriculum on every learner completion and every caption write. The filter itself stays simple and matches the existing style.
- The rebuild reads the curriculum with per-entity queries projected to the outline's attributes. Reads are still billed by item size (R-6), so this matters for the cost of the rebuild, not for My Learning, and only on structural changes.

## R-6: My Learning's reads

**Decision**: one request makes these reads:

| Read | Pattern | Grows with |
|------|---------|-----------|
| A1 the student's enrolments | `enrolment.query.byUser({ userId })`, all pages (existing GSI) | number of enrolments, about 300 bytes each (allowed by FR-008) |
| A2 the page's courses | `course.get([...])` batch get, at most `limit` keys | page size |
| A3 the page's outlines | `courseOutline.get([...])` batch get, at most `limit` keys, in parallel with A2 | page size × outline size |
| A4 lesson progress for the page | `progress.query.primary({ userId, courseId })` per page course | page size × that course's lessons |
| A5 item completions | `itemCompletion.query.primary({ userId, courseId })` only for page courses with a completed lesson, projected to `contentItemId` | page size × that course's completions |

- A1 is followed by the steps in memory: drop the dropped enrolments, sort by recency (`lastActivityAt`, else `createdAt`, newest first, then by `courseId`), count per tab, slice the page after the cursor.
- A4 and A5 run in parallel once A1 has picked the page. Their concurrency is bounded by the page size (at most 24).
- A2 and A3 use ElectroDB's batch get, which nothing in the repo uses yet. It may return keys as `unprocessed` and returns results unordered. The procedure matches results by `courseId`, retries unprocessed keys with backoff, and fails the request if any remain (tasks T010).
- Total: the enrolment list's pages + 2 + 2 × `limit` requests, 27 for the default page of 12 with one enrolment page and every course having a completed lesson, and **no read of any `module`, `lesson` or `contentItem` record**.

**Rationale**:
- A4 per course replaces the single cross-course progress query. That query grows with every lesson the student has ever touched, which is what FR-008 rules out.
- A batch get of at most 24 keys is one call, under the 100-key and 16 MB limits.
- The cost per page is about 12 × (course record + 55 KB outline in the worst case), roughly 100 read units against about 600 today for 12 large courses. It is the same for 12 enrolments or 150 (SC-002).

**Alternatives considered**:
- Putting the outline on the course record and reading only that. Rejected in R-1.
- Keeping one cross-course progress query. Simpler, but unbounded.

## R-7: Paging contract

**Decision**:
- `course.myEnrolments` takes `{ status: 'active' | 'completed', cursor?: string, limit?: number }` (`limit` 1 to 24, default 12).
- It returns:
  - `items`: the page's cards, with the fields unchanged;
  - `nextCursor`: string or null;
  - `counts: { active, completed }`;
  - `enrolledCourseIds`: every enrolment that isn't dropped.
- The cursor is opaque: base64url JSON `{ r: <recency ISO>, c: <courseId> }` of the last card returned. The next page starts after that position in the order R-6 defines.
- A malformed cursor is a `BAD_REQUEST`.

**Rationale**:
- A keyset cursor, unlike an offset, can't show a course twice when a course moves to the front between pages: the moved course is now before the cursor (FR-002, spec edge case).
- `counts` and `enrolledCourseIds` come from A1, which is read anyway, so the tabs stay exact (FR-003). The home page's "Courses to start" can then leave out every enrolled course (FR-004) without building their cards.
- The home page asks for `{ status: 'active', limit: 4 }`: the course last active in plus three others, as today. My Learning keeps one infinite query per tab.

**Alternatives considered**:
- Leaving out enrolled courses on the server in `course.publicList`. That procedure is public and shared, and per-user filtering would complicate it and its caching.
- One list for both tabs. The tabs would then fill unevenly, and "Completed" could need many pages before showing anything.

## R-8: Invariant

**Decision**:
- A new check, `course-outline-matches-curriculum`, in `databases/core-table/src/helpers/invariants/course-outline.ts`: every course in the snapshot has exactly one `courseOutline`, and it equals `buildCourseOutline` of the course's modules, lessons and items in the snapshot. No outline exists without its course.
- `courseOutlines` is added to `TableSnapshot` and `SNAPSHOT_ENTITIES`.
- The e2e fixture already polls until the checks pass, because the stream lags (`e2e/src/helpers/table-invariants.ts:19-54`), so the check holds after every test.

**Rationale**: Constitution IV. It also satisfies the `Invariant coverage` PR check for the new entity: the added lines under `helpers/invariants/` name it.

## R-9: Building outlines for existing courses

**Decision**:
- A tooling script, `pnpm nx run @discava/tooling-deploy:rebuild-course-outlines [-- <courseId> …]`, runs `rebuildCourseOutline` for the given courses. With no IDs it scans the `course` entity, which is allowed in tooling (constitution V).
- It targets local data, or the table named by `DISCAVA_DYNAMODB_CORE_TABLE_TABLE_NAME`, like `rebuild-analytics` (`tooling/deploy/src/analytics/rebuild-analytics.ts`).
- DEVELOPMENT.md and the deploy docs say to run it once after deploying this feature to a stage that has courses (FR-014).

**Rationale**: Constitution VII: fix development data by hand, with no read-time fallback that rebuilds a missing outline. The script is also the operator's tool for upgraded deployments.

## R-10: Load check on a deployed stage

**Decision**:
- A tooling script, `seed-my-learning-load --stage=discava-development --user <sub> [--clean]`, writes directly through core-table:
  - 150 published courses, each with 100 lessons in 20 modules and 500 text items with 4 KB bodies;
  - enrolments for the given user, with varied `lastActivityAt` and some completions;
  - then the outlines, through `rebuildCourseOutline`.
- `--clean` deletes everything it created, tagged by a course ID prefix.
- The table comes from `DISCAVA_DYNAMODB_CORE_TABLE_TABLE_NAME`, as for `rebuild-analytics`.
- Completed enrolments get matching item completions and progress, so the existing invariants hold on the stage.
- The published seed courses appear in the stage's catalogue until cleaned.
- Writing directly from `tooling-deploy` makes the `Invariant coverage` check report new writing packages, so that PR asks for the `no-new-invariant` label.
- The `(human)` quickstart step loads My Learning and the home page 100 times and records the timings (SC-001).
- It refuses to run when the table name contains `production`.

**Rationale**: SC-001 can only be measured on a deployed stage. Seeding through the APIs would take hours. The script is tooling outside a user request, so direct writes are allowed.
