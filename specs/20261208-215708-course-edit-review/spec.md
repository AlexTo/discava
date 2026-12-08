# Feature Specification: Review of Changes to a Published Course

**Feature Branch**: `openhands/issue-1723` (spec only; implementation PRs branch from `main`)

**Created**: 2026-12-08

**Status**: Draft

**Input**: User description: "Re-review of edits to a published course. Review applies only to first publication and to bringing back a taken-down course. Edits to a published course go live without review; takedown is the only control. Design whether some edits should need re-review, and how learners keep seeing the last approved version meanwhile."

**Parent issue**: #1723 (follow-up to #1330, admin course review)

**Design page**: [`design/course-review`](../../docs/src/content/docs/en/design/course-review.mdx) (extended); [`design/live-course-editing`](../../docs/src/content/docs/en/design/live-course-editing.mdx) (its "Actions in a published course" table says which edits wait for review)

## Clarifications

### Session 2026-12-08

Resolved without asking, using the recommended defaults. Each is listed again under "Decisions to confirm" in the pull request.

- Q: Should every edit to a published course wait for review? → A: No. Only changes that put new material in front of learners or buyers wait: the course's landing page (title, description, image, preview video, what learners will learn and the requirements), new modules, lessons and content items shown to learners for the first time, and a replaced video or file. Everything else goes live as today: corrections to text, titles, quizzes, video questions and assignment instructions, reordering, hiding, archiving, restoring content learners already had, price, the catalogue details (category, tags, level, language, length) and the course's other settings. Takedown stays the control for those.
- Q: How do learners keep seeing the last approved version while changes wait? → A: Changes that wait are kept beside what learners see, never written over it. Learners, the catalogue, search and the public pages keep the approved landing page, keep playing and downloading the approved video or file, and don't see new content until an administrator approves it. Approval switches all of a submission's changes over at once.
- Q: Does each waiting change go to the queue on its own, or does the instructor submit them together? → A: Together. Changes collect on the course until an instructor chooses "Submit changes for review". The submission is reviewed and decided as a whole, as a first publication is. An administrator can't approve part of it.
- Q: Can an instructor keep editing while changes wait for review? → A: Yes, as for a first publication. An approval only covers what the administrator saw: it is refused if the course changed after they opened it, as for a first publication (#1733). Changes made after the submission that the administrator didn't see stay waiting for the next submission.
- Q: What happens with review switched off on a stage? → A: Every edit goes live at once, as today. Nothing waits.

## User Scenarios & Testing *(mandatory)*

Review stops an empty, misleading or infringing course from going live, but only once. After approval, an instructor can rewrite the landing page, add lessons, or swap a video for something else, and learners and buyers see it straight away. The admin course review spec chose this on purpose, with takedown as the backstop. A takedown happens after learners have seen the change, and after buyers may have paid because of it.

This feature closes that gap for the changes that matter most, without making every typo fix wait for an administrator. Udemy works the same way: a published course's landing page changes and new content are reviewed before learners see them, while small corrections aren't.

### User Story 1 - New content in a published course reaches learners only after approval (Priority: P1)

An instructor adds a lesson with two videos to a published course and publishes it. With review required, the lesson doesn't appear to learners. The course editor marks it "Waiting for review" and offers "Submit changes for review". The instructor submits. An administrator finds the course in the review queue, marked "Changes to a published course", opens it in the student portal as a reviewer, and sees the new lesson marked "New". They approve. The lesson appears to every enrolled learner at that moment, learners' progress is recalculated as it is today when content is published, and the instructor is told.

**Why this priority**: New content is the most common change to a published course, and the easiest way to put unreviewed material in front of learners. The waiting state, the queue entry and the approval it needs are also what Stories 2 and 3 build on.

**Independent Test**: With review required, publish a course through review and enrol a learner. As the instructor, add and publish a module with a lesson and a content item. Check that the learner, the course outline and the public page don't show it. Submit the changes, open the course from the queue as an administrator, check that the new module is shown and marked new, and approve. Check that the learner now sees it, that their progress counts it, and that the instructor has a notification and an email.

**Acceptance Scenarios**:

1. **Given** review is required and a published course, **When** an instructor publishes a module, lesson or content item that learners have never seen, **Then** it stays out of sight for learners, the public course page and the course outline, and the editor marks it "Waiting for review".
2. **Given** a published course with content waiting for review, **When** an instructor chooses "Submit changes for review", **Then** the course appears in the review queue, oldest submission first, marked as changes to a published course, with the date submitted. Learners keep seeing the course as it was.
3. **Given** a published course with nothing waiting for review, **When** an instructor looks for "Submit changes for review", **Then** it isn't offered, and the API refuses a submission with "There are no changes waiting for review".
4. **Given** a submission of changes, **When** an administrator opens the course from the queue, **Then** they see the course as learners will see it after approval, every new module, lesson and content item is marked "New", and they can open and play each one without enrolling, as for a first publication.
5. **Given** a submission of changes, **When** an administrator approves it, **Then** every change in it reaches learners at once, enrolled learners' progress is recalculated as for content published today, the approval is recorded with who approved and when, and the instructors get an in-app notification and an email.
6. **Given** a published course, **When** an instructor hides, archives or restores content learners already had, reorders it, or corrects the text of an item, a module or a lesson, **Then** it applies at once, as today, with no review.

---

### User Story 2 - A changed landing page or a replaced video or file waits for approval (Priority: P1)

An instructor rewrites a published course's description, changes its image, and replaces a lesson's video. Learners keep watching the old video, and the catalogue, search and the public course page keep the old description and image. The editor shows the new versions as "Waiting for review", beside an "Undo change" for each. The administrator reviewing the submission sees the current and proposed landing page side by side, and the new video marked "Replaced". When they approve, the new landing page goes live everywhere and learners play the new video.

**Why this priority**: The landing page is what buyers pay for, and a replaced video is the takedown example the admin course review spec gives ("its content was replaced with something else after approval"). Ships with Story 1, because both are needed for the queue to mean "nothing unreviewed reaches learners".

**Independent Test**: With a published course and an enrolled learner, change the course's title and image and replace a video. Check that the learner, the catalogue, search and the public page still show the old title, image and video. Submit, approve as an administrator, and check that all three have changed. Repeat with "Undo change" on the title before submitting, and check that the title is never offered for review.

**Acceptance Scenarios**:

1. **Given** review is required and a published course, **When** an instructor changes its title, description, image, preview video, what learners will learn or its requirements, **Then** learners, the catalogue, search, search suggestions, the public course page and the instructor's public profile keep the approved values, and the editor shows the new values as "Waiting for review".
2. **Given** a published course, **When** an instructor replaces a content item's video or file, **Then** learners keep playing or downloading the approved one, the editor shows the new one as "Waiting for review" once it has finished processing, and the approved one is kept until a decision is made.
3. **Given** a change waiting for review, and not yet approved, **When** an instructor chooses "Undo change", **Then** the approved version is all there is again, and the change isn't part of any submission.
4. **Given** a submission with landing page changes, **When** an administrator opens it, **Then** they see the approved and proposed value of each changed field side by side, and each replaced video or file marked "Replaced", playable in both versions.
5. **Given** a submission with these changes, **When** an administrator approves it, **Then** the new landing page appears to learners and buyers, in the catalogue, search, search suggestions, the public course page and the instructor's profile within one minute, learners play or download the new video or file, and the approved ones they replace are removed as after a replacement today.
6. **Given** a replacement video that is still processing or has failed, **When** an instructor submits changes, **Then** the replacement is not part of the submission and learners keep the approved video. It can be submitted once it is ready.
7. **Given** a published course, **When** an instructor changes its price, category, tags, level, language, length, certificate settings or first-lesson prompt, **Then** it applies at once, as today.

---

### User Story 3 - An administrator sends changes back, and the instructor fixes or withdraws them (Priority: P1)

The administrator finds that the new lesson's video is someone else's work. They choose "Request changes" and explain. The course stays published exactly as it was, and the changes stay with the instructor, with the feedback at the top of the editor. The instructor removes the video, undoes the landing page change, and resubmits what is left; or withdraws the submission to keep working on it.

**Why this priority**: As for a first publication, a review that can only say yes is a rubber stamp. Ships with Stories 1 and 2.

**Independent Test**: Submit changes, request changes with feedback as an administrator, and check that learners still see the course as it was, and that the instructor sees the feedback in the editor, a notification and an email. Undo one change, resubmit, and check that the queue shows the course again with the history of the earlier request. Withdraw, and check that the course leaves the queue and its changes still wait.

**Acceptance Scenarios**:

1. **Given** a submission of changes, **When** an administrator requests changes with feedback of 1 to 5,000 characters, **Then** the course stays published as approved, the changes stay waiting with the instructor, the decision is recorded with the feedback, and the instructors get an in-app notification and an email that includes it.
2. **Given** changes sent back, **When** an instructor opens the course editor, **Then** the feedback, who sent it and when are shown at the top until the changes are submitted again.
3. **Given** changes sent back, **When** an instructor resubmits them, **Then** the course returns to the queue with its new submission date, and the reviewing administrator sees every earlier submission and decision.
4. **Given** a submission of changes, **When** an instructor chooses "Withdraw from review", **Then** the course leaves the queue, its changes stay waiting, and the withdrawal is recorded.
5. **Given** a submission of changes, **When** an administrator requests changes without feedback, **Then** it is refused: feedback is required.

---

### User Story 4 - An operator's deployment without review keeps editing as today (Priority: P3)

A school running Discava with review switched off edits its published courses as today: every change reaches learners at once.

**Why this priority**: It keeps the existing per-stage setting meaning one thing for both kinds of review. It is P3 because the default (review required) is what the platform's own stages use.

**Independent Test**: With review not required, change a published course's title, replace a video and publish a new lesson. Check that learners see all three at once and that "Submit changes for review" is never offered.

**Acceptance Scenarios**:

1. **Given** review is not required, **When** an instructor makes any change to a published course, **Then** it applies at once, as today, and nothing waits for review.
2. **Given** changes waiting for review, **When** a deployment switches review off, **Then** the changes that were waiting stay waiting until an instructor submits them and an administrator decides on them, or the instructor undoes them. Changes made afterwards apply at once.

---

### Edge Cases

- **The course changes after the administrator opened it**: approval is refused with the same message as for a first publication (#1733). The administrator reloads, sees the latest version, and decides again. A change the instructor made after submitting stays in the submission only if the administrator saw it before approving.
- **A change made after approval was decided**: it waits for the next submission. An approval never covers a change the administrator didn't see.
- **Two administrators decide on one submission at once**: exactly one decision is recorded, as for a first publication.
- **Content waiting for review is hidden or archived before it is submitted**: it is no longer a change; nothing about it waits. If it is published again later, it waits for review again, even when another submission was approved in between.
- **A new lesson in an approved module, or a new module with new lessons**: each new record learners have never seen waits. A new module's lessons and items reach learners together with it on approval.
- **New content under content that is itself hidden or archived**: it isn't shown to learners after approval either, because a record is only shown under visible ancestors, as today.
- **Content learners had, hidden by the instructor and shown again**: it applies at once. Learners had it before, so it was approved.
- **A video replaced twice before submission**: only the latest replacement is waiting; the earlier one is discarded as after a replacement today.
- **A video replaced after it was submitted, before approval**: the administrator sees the latest version that has finished processing when they open the course. If a newer one finishes after they opened it, approval is refused as above.
- **A content item with a replacement waiting is archived**: the replacement stays with the item. If the item is restored, the replacement is waiting again; it is never approved by restoring.
- **A content item with a replacement waiting is deleted permanently**: both versions are removed, as for any permanent delete.
- **Captions while a replacement waits**: caption edits and new caption languages apply to the replacement. Learners keep the approved video's captions as they were until the decision.
- **A video still processing its captions**: a new or replacement video is part of a submission once its automatic captions are finished, so the administrator sees it as learners will.
- **Undo while a replacement is still processing**: the replacement is abandoned and never reaches anyone.
- **An approved video or file that learners can't play or download** (its processing failed, or never finished): a new upload to it waits for review like any replacement. Learners keep having nothing to play until it is approved.
- **The length of a replaced video**: learners, the public course page and free-preview viewers see the approved video's length until the replacement is approved.
- **A removed description or image**: waits like a changed one. Learners keep the approved one until approval.
- **The last approved landing page field is cleared**: a landing page change can't leave a required field empty, as today.
- **A submission too large to approve at once**: a submission's changes reach learners together, so a submission holds a limited number of changed records (about 80; the plan fixes it). A larger one is refused when submitted, saying how many there are and to hide some new content for a later submission, as publishing a very large module is refused today.
- **An administrator enrolled in the course**: they can't review its changes, because they would see it as a learner. The review screen says so; another administrator decides.
- **A course taken down while its changes wait for review**: the takedown ends the submission and the course leaves the queue for changes; the changes stay waiting. Changes made to a taken-down course wait as they do on a published one, because its enrolled learners can still read it.
- **A taken-down course with changes waiting**: its changes stay waiting. An administrator's restore brings back the course as it was approved, not its waiting changes. A resubmission of a taken-down course is reviewed as a whole, waiting changes included, and approving it approves them too.
- **A course with changes waiting is archived by its instructor**: not while a submission waits (withdraw first), as for a first publication. Unsubmitted changes stay waiting through the archive and restore.
- **A first publication**: everything in a draft course is reviewed together when it is submitted, as today. Nothing in a draft course is a "change".
- **An administrator who teaches the course**: can't decide on its changes, as for a first publication.
- **A learner who opens a link to new content before approval**: sees "This lesson isn't available", as for hidden content today.
- **Free previews**: a new lesson marked as a free preview isn't shown to anyone outside the course's instructors and reviewing administrators until it is approved.
- **Certificates**: new content that is waiting doesn't count towards a learner's progress or certificate, because learners can't see it.
- **Feedback with formatting or links**: shown as plain text everywhere, including email, as for a first publication.
- **Local development**: the whole flow works under local development without an AWS account, with review required by default.

## Requirements *(mandatory)*

### Functional Requirements

**What waits for review**

- **FR-001**: With review required, these changes to a published or taken-down course MUST NOT reach learners, buyers, the catalogue, search, search suggestions, the public course page, the instructor's public profile or the course outline until an administrator approves them: (a) the course's title, description, image, preview video, what learners will learn and requirements; (b) a module, lesson or content item published for the first time; (c) a content item's replacement video or file.
- **FR-002**: Every other edit to a published course MUST apply at once, as today: text, titles and descriptions of modules, lessons and content items; quizzes, video questions and assignment instructions; reordering; hiding, archiving and restoring content learners already had; price, category, tags, level, language, length, certificate settings, caption languages and the first-lesson prompt.
- **FR-003**: While a change waits, learners MUST keep the approved version: the approved landing page, the approved video or file, and no sight of new content, including through direct links, free previews, progress and certificates.
- **FR-004**: Content that waits for review and is then hidden or archived before approval MUST wait for review again if it is published again.

**Submitting**

- **FR-005**: An instructor of a published course MUST be able to submit its waiting changes for review together. A submission with no waiting change MUST be refused.
- **FR-006**: A replacement video or file MUST be part of a submission only once it has finished processing.
- **FR-007**: An instructor MUST be able to undo a waiting landing page change or replacement, and to withdraw a submission. Withdrawing MUST leave the changes waiting.
- **FR-008**: Instructors MUST be able to keep editing while changes wait for review.
- **FR-009**: The course editor MUST mark every waiting change, and show the course's review state: changes not yet submitted, waiting for review, or sent back with feedback.

**Reviewing**

- **FR-010**: Submissions of changes MUST appear in the existing review queue with first publications, oldest first, marked as changes to a published course.
- **FR-011**: An administrator reviewing changes MUST see the course as learners will see it after approval, without enrolling and without anything recorded as learner activity, with new content marked "New", replaced videos and files marked "Replaced" and playable in both versions, and each changed landing page field shown beside its approved value.
- **FR-012**: An administrator MUST be able to approve a submission of changes, which MUST make all of them reach learners at once, recalculate enrolled learners' progress as publishing content does today, and replace the approved video or file versions it supersedes.
- **FR-013**: Approval MUST be refused if the course changed after the administrator opened it, as for a first publication (#1733).
- **FR-014**: An administrator MUST be able to request changes on a submission, with feedback of 1 to 5,000 characters. The course MUST stay published as approved, and its changes MUST stay waiting.
- **FR-015**: An administrator MUST NOT be able to decide on changes to a course they teach or are enrolled in. Two decisions on one submission MUST NOT both take effect.
- **FR-016**: A submission MUST be refused when it holds more changes than can reach learners together, with how many it holds and how to split it.

**Telling people and keeping a record**

- **FR-017**: Instructors of the course MUST get an in-app notification and an email when its changes are approved or sent back (with the feedback), and MUST be able to switch those emails off in their notification settings.
- **FR-018**: Every submission, withdrawal and decision on changes MUST be recorded in the course's review history with who, when and any feedback, beside its first-publication and takedown history.
- **FR-019**: Feedback MUST be shown as plain text everywhere, including email.

**Settings and other states**

- **FR-020**: With review not required on a stage, every change MUST apply at once, as today. Changes already waiting when review is switched off MUST stay waiting until decided or undone.
- **FR-021**: An administrator's restore of a taken-down course MUST NOT approve its waiting changes. Approving the resubmission of a taken-down course MUST approve them.
- **FR-022**: An instructor MUST NOT be able to archive a course while its changes wait for review.

**Platform**

- **FR-023**: Every flow above MUST work under local development without an AWS account.
- **FR-024**: The course review design page MUST describe review of changes, and the live course editing page MUST say which edits wait for review.

### Key Entities

- **Waiting change** (new): something on a published course that learners don't see yet: a proposed landing page field or preview video, a module, lesson or content item published but not yet approved, or a finished replacement video or file. It belongs to the course until it is approved, undone, or no longer a change.
- **Course review event** (existing): gains entries for a submission of changes, its withdrawal, its approval and a request for changes, each marked as being about changes, not a first publication.
- **Review queue entry** (existing): gains a mark saying whether it is a first publication or changes to a published course.
- **Notification** (existing): gains types for changes approved and changes sent back.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: With review required, 0 changes of the kinds in FR-001 reach learners without a recorded approval, checked after every end-to-end test.
- **SC-002**: While changes wait, what a learner sees of the course is unchanged: the same landing page, outline, content and media as before the changes, in every end-to-end test that makes them.
- **SC-003**: Approved changes reach every learner-facing page, the catalogue and search within one minute of approval.
- **SC-004**: An administrator can review and decide on a submission of a new lesson and a landing page change in under 2 minutes (measured by hand).
- **SC-005**: 100% of submissions, withdrawals and decisions on changes are in the course's history with who, when and why.
- **SC-006**: Instructors can still correct a typo in a published course's lesson text in one step, with the correction live at once.

## Assumptions

- Review of changes uses the same administrators, queue, reviewer mode, history, stage setting and self-review rule as review of a first publication. There is no separate reviewer role or setting.
- Corrections to existing text, quizzes and the other edits in FR-002 stay unreviewed. Takedown stays the control for them. Keeping a log of those live edits for administrators to look through is a possible follow-up.
- An administrator approves or sends back a whole submission. Approving part of one is out of scope.
- Price changes don't need review: they are the instructor's commercial decision, and learners who have paid keep access. Free previews, coupons and payouts are unchanged.
- Notifying administrators of new submissions is still the follow-up #1722. The admin home's count of waiting courses includes submissions of changes.
- Courses published before this feature have no waiting changes. Nothing is backfilled for them.
- A proposed course image is stored like any course image, at an address nobody is given until approval. Keeping it private before approval isn't required.
