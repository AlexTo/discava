# Contract: admin-api, changes to a published course

`packages/apis/admin-api/src/procedures/course.ts`, schemas in `src/schema/course.ts`. Every procedure is an `adminProcedure`. Writes go through `core-table/src/helpers/course-review.ts`.

## Shared shapes (changed)

```ts
AdminCourseSummarySchema = AdminCourseSummarySchema.extend({
  reviewKind: z.enum(['publication', 'changes']).optional(),   // set when state is in_review or changes are submitted
});

CourseReviewEventSchema.type gains 'changes_submitted' | 'changes_withdrawn' | 'changes_approved' | 'changes_sent_back'.
```

## `course.list` and `course.queueSummary` (changed)

- `course.list({ state: 'in_review' })` returns both kinds from the one queue, oldest first, each with `reviewKind`. A published course with changes submitted is listed there with `state: 'published'` and `reviewKind: 'changes'`.
- `queueSummary.waiting` counts both kinds.

## `course.get` (changed output)

Adds:

```ts
changes?: {                                   // present when the course has a change set
  submittedAt?: string,
  waitingCount: number,
  landing: { field: 'title' | 'description' | 'image' | 'learningOutcomes' | 'requirements',
             current: string | string[], proposed: string | string[] }[],   // image as URLs
  newRecords: { kind: 'module' | 'lesson' | 'contentItem', title: string, path: string }[],
  replaced: { kind: 'video' | 'file' | 'preview', title: string, path: string }[],
},
enrolledInCourse: boolean,                    // the caller is enrolled; they can't review its changes
```

`path` is the module and lesson titles, for the review screen's list. The administrator reads the content itself in the student portal.

## Transitions (mutations, new)

| Procedure | Input | From | Errors |
|---|---|---|---|
| `course.approveChanges` | `{ courseId, reviewedUpTo }` | changes submitted | `CONFLICT` "The course changed after you opened it: …" as `course.approve`: `refuseUnseenChanges` runs for a submission of changes too, and the transaction's `content_changed` maps to the same message; `PRECONDITION_FAILED` "The changes are too many to approve together (<n>, at most <limit>). Request changes so the instructor can split them" |
| `course.sendBackChanges` | `{ courseId, feedback: MessageSchema }` | changes submitted | as below |

Each returns the course as `course.get` would.

Common errors:
- `NOT_FOUND`: an unknown course.
- `FORBIDDEN` "You can't review a course you teach" (`teaches_course`).
- `FORBIDDEN` "You're enrolled in this course, so another administrator must review its changes" (`enrolled_in_course`): an enrolment that isn't dropped, as `requireLearnerOrReviewer` decides.
- `CONFLICT` "The changes are no longer waiting for review": withdrawn, already decided, or ended by a takedown.
- `BAD_REQUEST`: an empty or over-long message (zod).

`course.approve`, `requestChanges`, `takeDown` and `restore` keep their contracts. `takeDown` also ends a submission of changes (data-model.md "Writes per transition"). `approve` of a taken-down course's resubmission also approves its change set.
