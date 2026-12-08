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

`course.view`, `course.reviewLanding` (new), `course.reviewPreviewVideoUrl` (new), `contentItem.videoUrl`, `contentItem.fileUrl`, `quiz.view`, `videoQuestion.view`, `transcript.search`, `announcement.list`, `discussion.listQuestions`, `discussion.thread`.

- `course.view` gains `viewer: z.enum(['learner', 'reviewer'])` in its output.
- `course.reviewLanding` (`{ courseId }`): a signed-in query, for reviewers only, returning `PublicViewCourseOutputSchema` for a course in any reviewable state. Anyone else gets `NOT_FOUND`. `course.publicView` is unchanged: it is a public operation with no authorizer, so it can't know the caller.
- `course.reviewPreviewVideoUrl`: as `course.previewVideoUrl`, for reviewers, in the same dedicated signing function.
- `videoQuestion.view` returns a reviewer the questions in every reviewable state, as a learner sees them before answering.

Shared access helpers (`requireDiscussionAccess`, `loadQuiz`, `loadVideo`) take `mode: 'read' | 'write'`, defaulting to `'write'`. Only `'read'` accepts a reviewer.

## Procedures that don't

Every write keeps `requireEnrolment`, or the `'write'` mode of a shared helper, so a reviewer gets `FORBIDDEN` or `NOT_FOUND` exactly as any user who isn't enrolled:
- `contentItem.complete`, `saveVideoPosition`;
- `quiz.submitAttempt`, `videoQuestion.answer`;
- `assignment.uploadUrl`, `submit`;
- `discussion.ask`, `answerPrompt`, `reply`, `vote`, `accept`, `report`, `removeOwn`;
- `review.post`, `edit`, `delete`;
- `course.enrol`, `unenrol`, `dismissFirstLessonPrompt`;
- `payment.checkout`.

The learner's own reads are unchanged and throw for a reviewer, so the portal doesn't call them in reviewer mode: `course.myEnrolment`, `myLessonProgress`, `myItemCompletions`, `quiz.myAttempts`, `assignment.mySubmission`, `certificate.requirements`, `review.mine`, `payment.myOrder`.

A unit test lists every core-api procedure and asserts which of them accept a reviewer, so a new procedure has to be placed on one side.
