# Contract: portal screens

Each screen meets [`packages/websites/CLAUDE.md`](../../../packages/websites/CLAUDE.md): checked at 375px and 1440px, in the loading, empty, error and loaded states.

## Instructor portal: course editor (`my-courses_/$courseId`)

- **Changes bar**: shown on a published or taken-down course when `changeReview.state` isn't `none`. It reuses the editor's existing status area (`course-status-actions.tsx`).
  - `unsubmitted`: "<n> changes are waiting to be submitted. Learners see the course as it was approved." and **Submit changes for review**. Over the limit it says "At most <limit> changes can be approved together. Hide some new content to submit it later.", and the button is unavailable, with that text as the reason.
  - `in_review`: "Changes waiting for review since <date>" and **Withdraw from review**.
  - `sent_back`: the feedback banner (the shared `Alert`, plain text, line breaks kept, who and when), and **Submit changes for review**.
  - On a taken-down course the bar says the changes will be reviewed with the course, with no button of its own.
- **Badges**: each module, lesson and content item with `awaitingReviewSince`, and each item with `replacementAwaitingReviewSince`, shows "Waiting for review" as visible text beside its existing badges.
- **Landing page section**: each field with a pending value shows the proposed value, the label "Waiting for review", and **Undo change**. The live value is shown below it as "Learners see: …". The image does the same, with both images and their alt text.
- **Video and file items with a held replacement**: "Learners see the previous version until the change is approved", and **Undo change** (`contentItem.undoReplacement`). The preview video does the same.
- **Publish** on a module, lesson or item in a gated course: the confirm text says "Learners will see it once an administrator approves your changes."
- **Review history** lists the new event types: "Changes submitted", "Changes withdrawn", "Changes approved" and "Changes requested".

## Admin portal

- **`/courses`** with `state=in_review`: the table adds a "Review" column, "First publication" or "Changes", which becomes a label in the stacked rows below `sm`.
- **`/courses/$courseId`** for a course with `changes`:
  - a **Changes** section: the landing fields as two columns, "Learners see now" and "Proposed" (stacked below `sm`, each labelled); the new modules, lessons and items and the replaced media as a list, each with its path;
  - **Open as a learner** links to the course in the student portal, where the changes are marked;
  - the actions: **Approve changes** (confirm dialog: "Learners will see these changes at once") and **Request changes** (the existing feedback dialog);
  - `teachesCourse` or `enrolledInCourse` replaces the actions with the reason as text;
  - a `CONFLICT` shows its message in the dialog and refreshes the course, as for a first publication.

## Student portal: reviewer mode

- The reviewer banner adds, for a course with changes: "You're seeing this course with its changes. Learners don't see them until you approve."
- Every new module, lesson and content item shows a "New" badge, and every replaced video or file a "Replaced" badge, as visible text.
- A replaced video or file has a "Show the approved version" toggle that plays or downloads the approved one (`version: 'approved'`).
- On the landing page, each proposed field is shown with "Proposed" and, beneath it, the approved value labelled "Learners see now".
