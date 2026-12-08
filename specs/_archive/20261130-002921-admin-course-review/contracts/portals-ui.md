# Contract: portal screens

Each screen meets [`packages/websites/CLAUDE.md`](../../../../packages/websites/CLAUDE.md): checked at 375px and 1440px, in the loading, empty, error and loaded states.

## Instructor portal: course editor (`my-courses_/$courseId`)

- **Status badge** (`lib/course-status.ts`, the label maps in `route.tsx`, `my-courses/route.tsx`, `_authenticated/index.tsx`, `dashboard/route.tsx`): adds "Waiting for review" and "Taken down". The silent `?? 'Draft'` fallbacks become exhaustive over the review state, so a new state is a type error, not a wrong label. The editor reads `course.view`'s `review.state`. My Courses and the home page read `reviewState` from core-api `course.listByInstructor`, and the dashboard reads it from instructor-api `analytics.courseSummaries` (contracts/instructor-api-course-review.md).
- **Actions** (`course-status-actions.tsx`):
  - draft, review required: **Submit for review** (dialog: "An administrator checks your course before learners can see it. You can keep editing while you wait.");
  - draft, review not required: **Publish**, as today;
  - in review: **Withdraw from review**, and the text "Waiting for review since <date>";
  - taken down: **Submit for review**, and no Restore or Archive.
- **Decision banner** at the top of the editor: shown for `latestDecision` of `changes_requested` (until resubmitted) or `taken_down` (while taken down). It shows who sent it, when, and the message as plain text with line breaks kept. It uses the shared `Alert`.
- **Review history**: a "Review history" section listing `course.reviewHistory`, newest first.
- A taken-down course is editable. A plain archived course stays read-only. This applies to every editing gate: `route.tsx:173-177`, `quiz-builder-dialog.tsx:65`, `video-questions-dialog.tsx:77` and `questions/-components/lessons.ts:47`.
- **My Courses filter tabs** (`my-courses/route.tsx:43`): add "Waiting for review" and "Taken down".

## Admin portal

- **Nav**: "Courses" (`components/app-layout.tsx`).
- **Home**: a "Course review" card: "N courses waiting for review. The oldest has waited <duration>." or "No courses are waiting for review.", linking to `/courses`.
- **`/courses`**: a state picker in the URL (`?state=in_review` by default), and a table with Title, Instructors, Price, Submitted or Created, and Last change. It stacks at 375px. "Show more" pages with `useInfiniteQuery`. There is an "Open a course" field that takes a student or instructor portal course link or an ID.
- **`/courses/$courseId`**:
  - the summary;
  - **Open as a learner**, linking to `${portals.StudentPortal}/learn/<id>` (the landing page) in a new tab;
  - the history, as a list;
  - the actions for the state: **Approve** (confirm dialog), **Request changes** (dialog, required feedback with a 5,000-character counter), **Take down** (dialog, required reason, "Learners already enrolled keep read-only access. New learners can't find or buy it."), **Restore** (confirm dialog).
  - When `teachesCourse` is true, the actions are replaced by "You teach this course, so another administrator must review it."
  - A `CONFLICT` shows its message in the dialog and refreshes the course.
  - Running actions are `PendingButton`s, and results are announced in `StatusMessage`.

## Student portal: reviewer mode

- When `course.view` returns `viewer: 'reviewer'`, the course routes show a banner at the top of every course page: "You're reviewing this course as an administrator. Nothing you do here is saved."
- The player is read-only, as for an archived course: no completion, no quiz submission, no answering video questions, no posting.
- `/learn/<id>` shows the landing page from `course.reviewLanding`, with the price, the preview video and "Start reviewing" (to the course home) in place of Enrol or Buy. `/learn/<id>/start` opens the course home, never the first-lesson flow.
- The learner's own queries aren't made: `course.myEnrolment`, `myLessonProgress`, `myItemCompletions`, `quiz.myAttempts`, `assignment.mySubmission`, `certificate.requirements`, `review.mine`, `payment.myOrder`. Each would throw for a reviewer.
