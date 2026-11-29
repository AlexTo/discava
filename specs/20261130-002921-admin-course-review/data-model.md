# Data Model: Admin Course Review Before Publishing

All records are in the core table, through `@discava/core-table` (constitution V). Decisions are in [research.md](./research.md) R-1 to R-3.

## `course` (existing, two new attributes)

| Attribute | Type | Notes |
|---|---|---|
| `status` | `'draft' \| 'published' \| 'archived'` | Unchanged. No new value (R-1) |
| `submittedForReviewAt` | ISO string, optional | **New.** Set by `submitCourseForReview`, removed by every transition out of the waiting state |
| `takedown` | map, optional | **New.** `{ at: string, byUserId: string, byName: string, reason: string, priorStatus: 'published' | 'archived' }`. `priorStatus` is the status the course had when taken down. Set by `takeDownCourse`, removed by `approveCourse` and `restoreTakenDownCourse` |
| `publishedAt` | ISO string, optional | Unchanged meaning: when the course was first open to learners. Set by `publishCourse` when absent, so a first approval sets it to the moment of approval. Kept when already set, so a taken-down course's approval or restore doesn't move it |

Neither new attribute is part of any key or index. Both are written only by `helpers/course-review.ts`.

### Derived review state

`courseReviewState(course)` in `core-table/src/helpers/course-review.ts`, a pure function:

```ts
type CourseReviewState =
  | 'draft'          // status draft, nothing else set
  | 'in_review'      // submittedForReviewAt set (status draft, or archived with takedown)
  | 'published'
  | 'taken_down'     // takedown set, not resubmitted
  | 'archived';      // status archived, no takedown
```

A taken-down course that is resubmitted is `in_review` with `takedown` still set. The admin portal shows it as "Waiting for review (taken down)".

Labels: `draft` is "Draft", `in_review` "Waiting for review", `published` "Published", `taken_down` "Taken down" and `archived` "Archived", in every portal and in the spec.

### State transitions

```text
                 submit                    approve
   draft ───────────────────▶ in_review ──────────────▶ published
     ▲  ◀─── withdraw / request changes ──┘                  │
     │                                                        │ take down
     │                                                        ▼
  (instructor archive/restore as today,          taken_down ◀── archived
   never from in_review or taken_down)            │    ▲  (take down)
                                                  │    │ withdraw / request changes
                                          submit  ▼    │
                                         in_review (taken down)
                                                  │
                                          approve ▼
                                              published
```

Restore returns a taken-down course, resubmitted or not, to `takedown.priorStatus`: `published`, or `archived` when its instructor archived it before the takedown. From `archived`, the instructor's restore works as today.

A direct publish (`draft` to `published`) exists only with review not required. Full conditions are in research R-4.

## `courseReviewEvent` (new)

Append-only history of one course's review. Every attribute is `readOnly`, as on `certificateEvent`.

| Attribute | Type | Notes |
|---|---|---|
| `courseId` | string | Partition |
| `eventId` | string | UUIDv7 |
| `occurredAt` | ISO string | |
| `type` | `'submitted' \| 'withdrawn' \| 'approved' \| 'changes_requested' \| 'taken_down' \| 'restored' \| 'published'` | `published` is a direct publish with review off, or a backfill (R-10) |
| `actorId` | string | Cognito `sub`; `'system'` for a backfill or a seeded load course |
| `actorName` | string | Display name when written, so the history reads the same after a rename |
| `actorRole` | `'instructor' \| 'admin' \| 'system'` | |
| `message` | string, optional | The feedback (`changes_requested`, required) or reason (`taken_down`, required), 1 to 5,000 characters. Plain text |

**Keys**: primary `pk` = `courseId`; `sk` = `occurredAt#eventId`. It is **not** in the `curriculum` collection.

**Constants**: `COURSE_REVIEW_MESSAGE_MAX = 5000` in `helpers/course-review.ts`, used by the APIs' zod schemas and the portals' counters.

## `courseReviewQueueEntry` (new)

One per course waiting for review.

| Attribute | Type | Notes |
|---|---|---|
| `courseId` | string | |
| `submittedAt` | ISO string | Equals the course's `submittedForReviewAt` |
| `takenDown` | boolean | True when the course was taken down before this submission, for the queue's label |

**Keys**: primary `pk` = fixed (`courseReviewQueue`); `sk` = `submittedAt#courseId`. One partition for the whole queue (R-3).

## Access patterns

| # | Pattern | Who | How |
|---|---|---|---|
| A1 | List waiting courses, oldest first, paged | admin-api `course.list({ state: 'in_review' })` | Query the queue partition ascending, then batch-get the courses |
| A2 | Count waiting courses and the oldest's age | admin-api `course.queueSummary` | Query the queue partition, keys only (tens of entries) |
| A3 | List courses by state, newest first, paged | admin-api `course.list` | `course.byStatus` (`gsi1`) descending; `taken_down` filters `archived` on `takedown` exists; `archived` filters on `takedown` not exists |
| A4 | A course's history, newest first | admin-api `course.get`, instructor-api `course.reviewHistory` | Query `courseReviewEvent` by `courseId` descending |
| A5 | A course's state for the editor | instructor-api `course.view` | The course record (already read), plus A4's first event when the state needs its feedback |
| A6 | Whether a user may read a course as a reviewer | core-api `requireLearnerOrReviewer` | The course record (already read) plus `ctx.user.groups` |
| A7 | Every published course with no publishing event | tooling `backfill-course-review-events` | Scan, outside a user request (constitution V) |
| A8 | Invariant checks | `helpers/invariants/course-review.ts` | The table snapshot, as every invariant |

There are no new indexes.

## Writes per transition

Each runs as one transaction from `helpers/course-review.ts`:

| Transition | `course` | `courseReviewEvent` | Queue entry | Notifications | `courseInstructor` rows |
|---|---|---|---|---|---|
| Submit | set `submittedForReviewAt` | `submitted` | put | none | refresh `courseUpdatedAt` |
| Withdraw | remove `submittedForReviewAt` | `withdrawn` | delete | none | refresh |
| Approve | publish (as `publishCourse`), remove `submittedForReviewAt` and `takedown`, status `published` | `approved` | delete | `course_review.approved` × instructors | refresh |
| Request changes | remove `submittedForReviewAt` | `changes_requested` | delete | `course_review.changes_requested` × instructors | refresh |
| Take down | status `archived`, set `takedown` | `taken_down` | none | `course_review.taken_down` × instructors | refresh |
| Restore | status `takedown.priorStatus` (to `published` through publish's checks, as `publishCourse`), remove `takedown` (and `submittedForReviewAt`) | `restored` | delete if present | `course_review.restored` × instructors | refresh |
| Publish (review off) | as today | `published` | none | none | refresh |

At most about 6 + 3 × N items for N instructors: the course, the event, the queue entry and publish's 3 checks, plus one notification, its state and one `courseInstructor` refresh per instructor. That is well within DynamoDB's 100-item transaction limit, as a course has a handful of instructors.

## Invariants (new)

In `core-table/src/helpers/invariants/course-review.ts` (research R-10):

- `course-review-queue-matches-course`
- `course-review-state-valid`
- `course-published-has-approval`
- `course-review-event-actor`

Snapshot additions in `invariants/snapshot.ts`: `courseReviewEvents`, `courseReviewQueueEntries`.

## Impact check (constitution IV)

| Shared record | How this feature touches it | Existing checks that cover it | Change |
|---|---|---|---|
| `course` | New writer path (admin-api through core-table); new attributes; publish moves to core-table | `published-at-set`, `draft-course-nothing-archived` (`invariants/curriculum.ts`), `instructor-course-updated-at`, `enrolment-in-published-course` (`invariants/student-activity.ts:310-330`) | Unchanged meaning: a waiting course is still `draft`, and a taken-down one still `archived`. Each transition test asserts these still hold. `instructor-course-updated-at` covers admin-api writes because the refresh moves to core-table |
| `courseInstructor` | `courseUpdatedAt` refreshed by admin transitions | `instructor-course-updated-at` | None; covered by the moved helper |
| `notification` | Four new types | The notification registry test (`notification-types.test.ts`) and existing notification invariants | Registry test extended with the four types |
| `enrolment`, `order` | Read only, through today's `status` checks | Existing order and enrolment invariants | None: a takedown is an archive to them |
| `lessonProgress`, enrolment progress | Edits to a taken-down course (now editable) trigger progress recalculation, as edits to a published course do (`progress-recalculation.ts:51-61`) | The progress invariants in `invariants/student-activity.ts` | None; tasks.md T031 tests that an edit to a taken-down course recalculates enrolled learners' progress and keeps those invariants |
| `courseOutline`, search documents | React to `status` changes from the stream as today | `course-outline-matches-curriculum`; search reindex | None: outlines don't read status, and search already deletes a course that isn't `published` |
