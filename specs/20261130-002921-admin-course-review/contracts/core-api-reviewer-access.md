# Contract: core-api read access for reviewers

`packages/apis/core-api/src/helpers/course-access.ts` (new), used by the read procedures in research R-5.

## `requireLearnerOrReviewer(course, enrolment, user)`

Returns `'learner' | 'reviewer'`, or throws:

| Caller | Course state | Result |
|---|---|---|
| Enrolled (not dropped) | any | `'learner'` (as `requireEnrolment` today) |
| In the `admin` group, not enrolled | `in_review`, `published`, `taken_down`, `archived` | `'reviewer'` |
| In the `admin` group, not enrolled | `draft` (not submitted) | `NOT_FOUND` |
| Anyone else | `published` | `FORBIDDEN` "Enrol in the course to view it" (unchanged) |
| Anyone else | otherwise | `NOT_FOUND` (unchanged) |

An enrolled administrator is a `'learner'`: their own learning is recorded as anyone's.

## Procedures that accept a reviewer

`course.view`, `contentItem.videoUrl`, `contentItem.fileUrl`, `quiz.view`, `videoQuestion.view`, `transcript.search`, `announcement.list`, `discussion.listQuestions`, `discussion.thread`.

`course.view` gains `viewer: z.enum(['learner', 'reviewer'])` in its output.

## Procedures that don't

Every write keeps `requireEnrolment`, so a reviewer gets `FORBIDDEN` or `NOT_FOUND` exactly as any user who isn't enrolled. The learner's own reads (`course.myEnrolment`, `myLessonProgress`, `myItemCompletions`, `quiz.myAttempts`, `certificate.requirements`) are unchanged.

A unit test lists every core-api procedure and asserts which of them accept a reviewer, so a new procedure has to be placed on one side.
