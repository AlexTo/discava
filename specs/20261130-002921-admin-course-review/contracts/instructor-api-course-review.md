# Contract: instructor-api course review procedures

`packages/apis/instructor-api/src/procedures/course.ts` (existing procedures) and a new `course-review.ts`, with schemas in `src/schema/course.ts`. All are `courseInstructorProcedure`: any instructor of the course (there is no owner role).

## `course.view` (query, changed output)

Gains:

```ts
review: {
  state: CourseReviewStateSchema,            // as admin-api's
  required: boolean,                         // the stage's courseReview.required (research R-6)
  submittedAt?: string,
  latestDecision?: {                         // the newest approved / changes_requested / taken_down / restored event
    type: 'approved' | 'changes_requested' | 'taken_down' | 'restored',
    at: string,
    byName: string,
    message?: string,
  },
}
```

`status` keeps its three values.

## `course.publish` (mutation, changed)

- With `review.required`: `PRECONDITION_FAILED` "Submit the course for review". Nothing is written.
- Otherwise: as today, through core-table's `publishCourse`, and it writes a `published` event.

## `course.submitForReview` (mutation, new)

```ts
input:  { courseId }
output: the course, as course.view
```

- From `draft`, or `taken_down` (any stage setting: a taken-down course always comes back through review, FR-017).
- `PRECONDITION_FAILED` "Add at least one visible content item before publishing the course" when there is none (FR-002).
- `CONFLICT` "The course is already waiting for review" when it is.
- `PRECONDITION_FAILED` "Restore the course before submitting it" for an archived course that isn't taken down.

## `course.withdrawFromReview` (mutation, new)

```ts
input:  { courseId }
output: the course, as course.view
```

From `in_review`. `CONFLICT` "The course is no longer waiting for review" otherwise.

## `course.reviewHistory` (query, new)

```ts
input:  { courseId }
output: { history: CourseReviewEventSchema[] }    // newest first
```

Decisions, feedback and reasons on the instructor's own course (FR-022). Actor names are shown, not IDs.

## `course.archive` and `course.restore` (mutations, changed)

- `course.archive`: becomes conditional. `CONFLICT` "Withdraw the course from review before archiving it" when it is waiting, with `notExists(submittedForReviewAt)` in its condition. `PRECONDITION_FAILED` "An administrator took this course down" when it is taken down, with `notExists(takedown)`.
- `course.restore`: `PRECONDITION_FAILED` "An administrator took this course down. Submit it for review to bring it back" when `takedown` is set, with `notExists(takedown)` in its condition, so a concurrent takedown wins.

## Course lists (changed outputs)

core-api `course.listByInstructor` and instructor-api `analytics.courseSummaries` gain `reviewState: CourseReviewStateSchema` per course: the state only, never feedback or a reason (research R-12).

## Curriculum writes on a taken-down course

Allowed (spec US3, scenario 5). `requireCourseNotArchived` and `activeCourseCheck` accept an archived course with `takedown`. Plain archived courses stay read-only.
