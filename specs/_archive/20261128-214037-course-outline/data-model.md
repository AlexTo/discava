# Data Model: A Precomputed Course Outline

**Feature**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md) | **Research**: [research.md](./research.md)

## New entity: `courseOutline`

`packages/databases/core-table/src/entities/course-outline.ts`, exported from `entities/index.ts` and added to `service.ts`. It is **not** in the `curriculum` collection (research R-1).

| Attribute | Type | Rules |
|-----------|------|-------|
| `courseId` | string | required; the course's ID |
| `modules` | list of `OutlineModule` | required; may be empty; in course order |
| `builtAt` | ISO string | required; set by `rebuildCourseOutline` on each write |

`OutlineModule`:

| Attribute | Type | Rules |
|-----------|------|-------|
| `moduleId` | string | required |
| `title` | string | required; the module's title |
| `lessons` | list of `OutlineLesson` | required; may be empty; in the module's lesson order |

`OutlineLesson`:

| Attribute | Type | Rules |
|-----------|------|-------|
| `lessonId` | string | required |
| `title` | string | required |
| `itemIds` | list of string | required; may be empty; the lesson's effectively visible content items, in `order` |

**Keys** (primary index only):
- `pk` = `courseId`, the course's partition, shared with `course`, the curriculum, `enrolment` and `courseInstructor`.
- `sk` = `[]`, so ElectroDB renders the entity's fixed prefix (`$courseoutline_1`). The prefix keeps it out of `begins_with(sk, "$curriculum")`, so no curriculum query or `loadCurriculum` reads it.

**Derivation** (`buildCourseOutline(curriculum)` in `helpers/course-outline.ts`):
1. `filterEffectivelyVisible({ modules, lessons, contentItems })`.
2. Sort the visible modules by `order`.
3. For each module, its visible lessons sorted by `order`.
4. For each lesson, the IDs of its visible items sorted by `order`.

The result is deterministic for a given curriculum, so two builds can be compared with deep equality (research R-3).

**Size**: at most about 55 KB for 20 modules, 100 lessons and 500 items. `rebuildCourseOutline` throws `CourseOutlineTooLargeError` (new, in `helpers/errors.ts`) when the encoded record exceeds 380 KB (research R-4).

**Writers**: only `rebuildCourseOutline` (core-table), which puts the record, or deletes it when the course no longer exists. Callers: the `course-outline` stream handler and the `rebuild-course-outlines` tooling script.

## Functions on the outline (`helpers/course-outline.ts`)

These replace the per-card logic in `my-enrolments.ts:96-134`, with the same results (SC-003):

- `nextLessonFrom(outline, completedLessonIds)` → `{ lessonId, title, moduleTitle, moduleIndex } | null`.
  - It returns the first lesson, in outline order, whose ID is not in `completedLessonIds`.
  - `moduleIndex` is the module's position in `outline.modules` (0-based), as today.
- `newItemCountFrom(outline, completedLessonIds, completedItemIds)` → number.
  - It counts the item IDs of lessons in `completedLessonIds` that are not in `completedItemIds`.
- `hasCompletedLesson(outline, completedLessonIds)` → boolean. It decides whether access pattern A5 runs for a course.

A missing outline (`undefined`) gives `nextLesson: null` and `newItemCount: 0`, and no A5 read (spec FR-006).

## Access patterns

| ID | Who | Pattern | Key or index |
|----|-----|---------|--------------|
| A1 | `course.myEnrolments` | the student's enrolments | `enrolment.query.byUser({ userId })` (existing `gsi1pk-gsi1sk-index`), all pages |
| A2 | `course.myEnrolments` | the page's course records | `course.get([{ courseId }, …])`, batch get, at most 24 keys |
| A3 | `course.myEnrolments` | the page's outlines | `courseOutline.get([{ courseId }, …])`, batch get, at most 24 keys |
| A4 | `course.myEnrolments` | lesson progress for one page course | `progress.query.primary({ userId, courseId })` (sort key prefix `courseId`) |
| A5 | `course.myEnrolments` | item completions for one page course with a completed lesson | `itemCompletion.query.primary({ userId, courseId })`, projected to `contentItemId` |
| A6 | `rebuildCourseOutline` | a course's modules, lessons and items with the outline's attributes | `module`, `lesson`, `contentItem` `query.primary({ courseId })`, consistent, all pages, projected |
| A7 | `rebuildCourseOutline` | the stored outline | `courseOutline.get({ courseId })`, consistent |
| A8 | `rebuild-course-outlines` (tooling only) | every course ID | scan of the `course` entity, allowed outside a user request (constitution V) |

No new index. No scan in a user request.

## Snapshot and invariant

- `TableSnapshot.courseOutlines` and `SNAPSHOT_ENTITIES` (`helpers/invariants/snapshot.ts`).
- `course-outline-matches-curriculum` (`helpers/invariants/course-outline.ts`):
  1. For every `course` in the snapshot there is exactly one `courseOutline` with its `courseId`.
  2. Its `modules` deep-equals `buildCourseOutline` of the snapshot's modules, lessons and items for that course.
  3. No `courseOutline` exists without a `course`.

## Stream router

- **New feature `course-outline`** in `STREAM_FEATURES`:
  - filter in `helpers/course-outline-stream.ts`: INSERT, MODIFY and REMOVE of `module`, `lesson` and `contentItem`; INSERT of `course`;
  - handler `course-outline`; batch `{ maxRecords: 100, windowSeconds: 5 }`; `maxReceiveCount: 5`; `maxConcurrency: 2`.
- **Existing features**: the new entity is written by the new feature's handler and by tooling. `stream-features.test.ts` gains a case asserting that a `courseOutline` INSERT, MODIFY or REMOVE reaches no feature, so the rebuild can't start one (in particular `progress-recalculation`, `search-indexing` and `analytics-update`).

## State and lifecycle

```text
course INSERT ──► outline { modules: [] }
curriculum change (structural) ──► rebuild ──► outline matches curriculum
curriculum change (non-structural: body, captions, activity count) ──► skipped
course missing at rebuild ──► outline deleted
```

The outline has no states of its own. It is a pure function of the curriculum, stored.
