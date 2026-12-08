# Contract: admin-api `course` router

`packages/apis/admin-api/src/procedures/course.ts`, with schemas in `src/schema/course.ts` (re-exported from `schema/index.ts`). Every procedure is an `adminProcedure`, so callers must be in the `admin` group (`init.ts`). Writes go through `core-table/src/helpers/course-review.ts` (research R-2); admin-api writes nothing directly.

## Shared shapes

```ts
CourseReviewStateSchema = z.enum(['draft', 'in_review', 'published', 'taken_down', 'archived']);

CourseReviewEventSchema = z.object({
  eventId: z.string(),
  type: z.enum(['submitted', 'withdrawn', 'approved', 'changes_requested', 'taken_down', 'restored', 'published']),
  occurredAt: z.string(),
  actorName: z.string(),
  actorRole: z.enum(['instructor', 'admin', 'system']),
  message: z.string().optional(),
});

AdminCourseSummarySchema = z.object({
  courseId: z.string(),
  title: z.string(),
  state: CourseReviewStateSchema,
  takenDown: z.boolean(),                 // true for taken_down, and for in_review after a takedown
  instructorNames: z.array(z.string()),
  priceAmount: z.number().int(),          // minor units; 0 is free
  currency: z.string().optional(),
  submittedAt: z.string().optional(),     // in_review only
  updatedAt: z.string(),                  // the course's last change
});

MessageSchema = z.string().trim().min(1).max(COURSE_REVIEW_MESSAGE_MAX);   // 5,000
```

## `course.list` (query)

```ts
input:  { state: CourseReviewStateSchema, title?: string (trimmed, 1-200), cursor?: string (min 1), limit: int 1-50, default 20 }
output: { items: AdminCourseSummarySchema[], cursor: string | null }
```

- `in_review`: oldest submission first, from the queue (data-model A1).
- Every other state: newest course first (A3).
- `title` keeps the courses whose title contains it, ignoring case, in every state including `in_review`. The list reads on until `limit` courses match or the state ends.
- A malformed cursor is `BAD_REQUEST` "Invalid cursor".

## `course.queueSummary` (query)

```ts
input:  none
output: { waiting: int >= 0, oldestSubmittedAt: string | null }
```

## `course.get` (query)

```ts
input:  { courseId: string (uuid) }
output: AdminCourseSummarySchema & {
  description: string,
  moduleCount: int, lessonCount: int, itemCount: int,   // effectively visible only, as learners see
  takedown?: { at: string, byName: string, reason: string },
  history: CourseReviewEventSchema[],                   // newest first, complete
  teachesCourse: boolean,                               // the caller is an instructor of it (FR-011)
}
```

An unknown course is `NOT_FOUND`.

## Transitions (mutations)

| Procedure | Input | From | Errors |
|---|---|---|---|
| `course.approve` | `{ courseId, reviewedUpTo }` (the course's `updatedAt` as the administrator last read it) | `in_review` | `CONFLICT` "The course changed after you opened it: …" naming what changed when the course changed after `reviewedUpTo`; see below; `PRECONDITION_FAILED` "Add at least one visible content item before publishing the course" when the course has none |
| `course.requestChanges` | `{ courseId, feedback: MessageSchema }` | `in_review` | see below |
| `course.takeDown` | `{ courseId, reason: MessageSchema }` | `published`, or `archived` with `publishedAt` | see below; `PRECONDITION_FAILED` "Only a course that was published can be taken down" for an archived course never published |
| `course.restore` | `{ courseId }` | `taken_down`, or `in_review` with `takenDown` | returns the course to the status it had before the takedown (`published` or `archived`); see below; `PRECONDITION_FAILED` "Add at least one visible content item before publishing the course" when restoring to `published` and the course has none |

Each returns the course as `course.get` would.

Common errors:
- `NOT_FOUND`: an unknown course.
- `FORBIDDEN` "You can't review a course you teach": the caller is one of the course's instructors (FR-011).
- `CONFLICT` "The course is no longer waiting for review", or "The course is no longer published": the state isn't one the transition starts from. This includes losing a race to another decision or a withdrawal (FR-012).
- `BAD_REQUEST`: an empty or over-long message (zod).

Each transition records its event and notifies the course's instructors in the same transaction (research R-4, R-7).
