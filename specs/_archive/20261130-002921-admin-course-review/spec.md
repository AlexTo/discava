# Feature Specification: Admin Course Review Before Publishing

**Feature Branch**: `20261130-002921-admin-course-review` (spec only; implementation PRs branch from `main`)

**Created**: 2026-11-30

**Status**: Draft

**Input**: User description: "Admin course review before publishing. An instructor submits a course for review instead of publishing it; admins get a review queue in the admin portal, open the course as a learner would see it, and approve it (it is published) or send it back with feedback the instructor sees, fixes and resubmits. Admins can take down a published course with a reason and restore it. Instructors are notified at each step. A per-stage setting decides whether review is required."

**Parent issue**: #1330

**Design page**: [`design/course-review`](../../../docs/src/content/docs/en/design/course-review.mdx) (new); [`design/live-course-editing`](../../../docs/src/content/docs/en/design/live-course-editing.mdx) ("Lifecycle of a course" links to it)

## Clarifications

### Session 2026-11-30

Resolved without asking, using the recommended defaults (non-interactive run). Each is listed again under "Decisions to confirm" in the pull request.
The maintainer confirmed every answer below unchanged on 2026-12-08 (T047).

- Q: Does review apply only to a course's first publication, or also to edits of a published course? → A: First publication only, plus bringing a taken-down course back. Edits to a published course go live as today (live course editing); takedown is the control for them.
- Q: What do learners already enrolled in a course keep when it is taken down? → A: What they keep when an instructor archives a course today: they can open and read it, read-only, with their progress and certificates, and see that it is no longer available. New enrolments, checkouts and free previews stop, and a checkout that completes afterwards is refunded as for an archived course.
- Q: How does an administrator look through a course they are reviewing? → A: As a learner would, in the student portal's course player, opened from the review queue, without enrolling. Everything is read-only for them: nothing they do records progress, completions, quiz attempts, discussion posts or analytics.
- Q: Are administrators told when a course is submitted? → A: Not by notification or email in this feature. The admin home shows how many courses wait and for how long. Administrators are only known to the sign-in service, so sending to all of them needs its own design; it is a follow-up.
- Q: Is review required on every stage, including local development? → A: Yes, by default, so local development and the end-to-end tests run the same flow as production. A deployment can switch it off with a per-stage setting.
- Q: What does an administrator's restore bring a taken-down course back to? → A: The status it had before the takedown. A course that was published is published again. A course its instructor had archived goes back to archived, and the instructor decides whether to restore it, as for any archived course. Decided by the maintainer in review of the spec.

## User Scenarios & Testing *(mandatory)*

Courses can be sold now, but a course goes live the moment its instructor publishes it. Nobody else sees it before learners can find it, pay for it and enrol. An empty, misleading or infringing course reaches the catalogue, search, the public course pages and checkout straight away, and the admin portal has no way to find a course, let alone take one down.

The large platforms review first. Udemy reviews every new course against its quality standards before it is published, and tells the instructor what to fix. Discava has no public instructors yet, so adding the step now costs nothing; adding it after paid courses are live means grandfathering them.

This feature puts an administrator between "ready" and "live" for a course's first publication, and gives administrators a way to take a live course down.

### User Story 1 - An instructor's new course goes live only after an administrator approves it (Priority: P1)

An instructor finishes a draft course and chooses "Submit for review". The course stays unpublished, and its editor says it is waiting for review. An administrator opens the admin portal, sees the course at the top of a review queue (oldest first), opens it and looks through it as a learner would, in the student portal: the landing page, the price, and every lesson and content item, without enrolling. They approve it. The course is published at that moment, exactly as if the instructor had published it today, and the instructor is told.

**Why this priority**: This is the control being added. Without it nothing else in the feature matters.

**Independent Test**: With review required, as an instructor submit a draft course with content. Check that it appears nowhere a learner can see it (catalogue, search, public page, checkout, enrolment). As an administrator, open it from the queue, play a lesson, open a quiz and a file, and approve. Check that the course is now published, findable and purchasable, and that the instructor has a notification and an email.

**Acceptance Scenarios**:

1. **Given** review is required and a draft course with at least one visible content item, **When** an instructor of the course chooses "Submit for review", **Then** the course is waiting for review, stays invisible to learners, and its editor shows "Waiting for review" with the date it was submitted.
2. **Given** review is required, **When** an instructor tries to publish a draft course directly (from any client), **Then** it is refused and the course stays a draft.
3. **Given** courses waiting for review, **When** an administrator opens the review queue, **Then** they see every waiting course, oldest submission first, with its title, instructors, price and when it was submitted.
4. **Given** a course waiting for review, **When** an administrator opens it from the queue, **Then** they can read its landing page and open every module, lesson and content item that learners would see, including playing videos, opening files and reading quizzes, without enrolling, and nothing they do is recorded as a learner's activity.
5. **Given** a course waiting for review, **When** an administrator approves it, **Then** it is published at that moment, the approval is recorded with who approved it and when, and the instructors get an in-app notification and an email.
6. **Given** a draft course with no visible content item, **When** an instructor submits it, **Then** it is refused with the same message as publishing an empty course today.

---

### User Story 2 - An administrator sends a course back with feedback, and the instructor fixes and resubmits it (Priority: P1)

The administrator finds problems: a lesson with no content, a misleading title, audio that can't be heard. They choose "Request changes" and write what to fix. The course goes back to draft. Its instructors get a notification and an email, and the course editor shows the feedback at the top until they resubmit. They fix the course and submit it again; it returns to the queue, and the administrator can see the earlier feedback.

**Why this priority**: A review that can only say yes is a rubber stamp. Stories 1 and 2 ship together.

**Independent Test**: Submit a course, request changes with feedback as an administrator, and check that the instructor sees the feedback in the editor, in a notification and in an email. Edit the course, resubmit, and check the queue shows the course again with the history of the earlier request.

**Acceptance Scenarios**:

1. **Given** a course waiting for review, **When** an administrator chooses "Request changes" without writing feedback, **Then** it is refused: feedback is required.
2. **Given** a course waiting for review, **When** an administrator requests changes with feedback, **Then** the course is a draft again, the decision is recorded with who made it, when and the feedback, and the instructors get an in-app notification and an email that includes the feedback.
3. **Given** a course sent back with feedback, **When** an instructor opens its editor, **Then** the feedback, who sent it and when are shown at the top, until the course is submitted again.
4. **Given** a course sent back, **When** an instructor resubmits it, **Then** it returns to the queue with its new submission date, and the administrator reviewing it sees every earlier submission and decision.
5. **Given** a course waiting for review, **When** an instructor chooses "Withdraw from review", **Then** it is a draft again and leaves the queue, and the withdrawal is recorded.

---

### User Story 3 - An administrator takes down a published course, and can restore it (Priority: P2)

A published course turns out to break the platform's rules: it copies someone else's work, or its content was replaced with something else after approval. An administrator finds it in the admin portal's course list (or opens it from its link), chooses "Take down" and gives a reason. The course disappears from the catalogue, search, the public course pages and the instructor's public profile, and can no longer be bought or enrolled in. Its instructors are told why. They can't republish it themselves: they fix it and submit it for review again. An administrator can also restore it directly, which returns it to the status it had before the takedown.

**Why this priority**: Review at first publication doesn't stop a course from being changed afterwards, and edits to a published course go live without review. Takedown is the backstop. It is P2 because it is needed less often than review, and because the catalogue is small before launch.

**Independent Test**: Publish a course, enrol a learner, then take it down as an administrator with a reason. Check that it is gone from the catalogue, search, public page, instructor profile and sitemap; that checkout and free enrolment are refused; that the enrolled learner can still open it read-only, marked as no longer available; and that the instructor sees the reason and can't publish or restore it. Then restore it as an administrator and check it is back everywhere.

**Acceptance Scenarios**:

1. **Given** the admin portal, **When** an administrator opens the course list, **Then** they can list courses by state (waiting for review, published, taken down, archived, draft), and open any course from its student portal or instructor portal link or its ID.
2. **Given** a published or archived course, **When** an administrator takes it down without a reason, **Then** it is refused: a reason is required.
3. **Given** a published or archived course, **When** an administrator takes it down with a reason, **Then** it stops appearing in the catalogue, search, suggestions, public course page, instructor profile and sitemap, can't be bought or enrolled in, and its instructors get an in-app notification and an email with the reason.
4. **Given** a taken-down course, **When** a learner enrolled before the takedown opens it, **Then** they can open and read it read-only, with their progress and certificates, exactly as in an archived course today.
5. **Given** a taken-down course, **When** an instructor opens its editor, **Then** they see the reason, can edit it and submit it for review, and can't publish, archive or restore it themselves.
6. **Given** a taken-down course, **When** an administrator approves its resubmission, **Then** it is published again everywhere, and the instructors are told.
7. **Given** a taken-down course, **When** an administrator restores it, **Then** it returns to the status it had before the takedown: published again everywhere if it was published, or archived if its instructor had archived it. The instructors are told.
8. **Given** a taken-down course, **When** a checkout for it was started before the takedown and completes afterwards, **Then** the learner is enrolled or refunded exactly as for a course archived in the same moment today.

---

### User Story 4 - An administrator knows when work is waiting (Priority: P3)

An administrator opening the admin portal sees how many courses are waiting for review and how long the oldest has waited, without opening the queue.

**Why this priority**: Review is only as fast as someone noticing it. It is P3 because a small team can check the admin home by hand at first. Telling administrators by notification or email is a follow-up (see Clarifications).

**Independent Test**: Submit two courses a day apart. Open the admin home: it shows "2 courses waiting for review", with the oldest's age and a link to the queue. Approve one: the count drops to 1.

**Acceptance Scenarios**:

1. **Given** courses waiting for review, **When** an administrator opens the admin home, **Then** it shows how many are waiting and how long the oldest has waited, with a link to the queue.
2. **Given** no course is waiting, **When** an administrator opens the admin home, **Then** it says nothing is waiting.

---

### User Story 5 - An operator can run a deployment without review (Priority: P3)

Discava is deployed by other people. A school running it for its own teachers may not want an extra step. A per-stage setting decides whether review is required. With it off, instructors publish directly as today, and administrators can still take courses down.

**Why this priority**: It keeps the feature from forcing a workflow on every deployment. It is P3 because the default (review required) is what the platform's own stages use.

**Independent Test**: With review not required, publish a draft course directly as an instructor: it is published, with no queue entry. Take it down as an administrator and check the instructor can't republish it until an administrator restores it.

**Acceptance Scenarios**:

1. **Given** review is not required, **When** an instructor publishes a draft course, **Then** it is published at once, as today, and "Submit for review" is not shown.
2. **Given** review is not required, **When** an administrator takes down a course, **Then** it behaves as in User Story 3, and the instructor's "Submit for review" becomes "Ask for it to be restored", which puts it in the queue.
3. **Given** review is switched from not required to required, **Then** courses already published stay published, and only drafts need review from then on.

---

### Edge Cases

- **Two administrators decide on the same course at once**: exactly one decision is recorded; the other is told the course was already decided and sees the result.
- **An instructor edits a course while it waits**: allowed. The administrator always sees the course as it is now, and approval publishes it as it is at that moment. The queue shows when the course last changed after its submission.
- **An instructor withdraws a course while an administrator is looking at it**: the administrator's decision is refused with "The course is no longer waiting for review".
- **A course loses its last visible content item while waiting** (deleted or hidden): approval is refused with the same message as publishing an empty course; the administrator can request changes instead.
- **An administrator who teaches the course**: they can't approve, request changes on, take down or restore their own course. A deployment with one administrator who is also its only instructor turns review off (User Story 5).
- **A course archived by its instructor while waiting**: not allowed; the instructor withdraws it first.
- **An archived course that was published before**: restoring it from archive brings it back as published without review, as today. A course that was never published restores to draft.
- **A taken-down course with a learner mid-checkout**: handled as a course archived at that moment (User Story 3, scenario 8).
- **A taken-down course in learners' My Learning, certificates and reviews**: it shows in My Learning as an archived course does today; enrolled learners keep their progress and certificates; existing reviews stay but can't be added to, and the course is not shown on the instructor's public profile.
- **An instructor tries to get round a takedown** by archiving and restoring the course: restoring a taken-down course is refused; only an administrator's restore or approval brings it back.
- **An archived course that was never published**: it can't be taken down; no learner can see it, and taking it down would let a restore publish it without review.
- **A course archived by its instructor, then taken down**: an administrator's restore returns it to archived, not published. The instructor can then restore it from archive, as for any archived course.
- **A taken-down course with no visible content left**: restoring it to published is refused with the same message as publishing an empty course. Restoring it to archived isn't.
- **An administrator opens a course's learner view without the review link** (for example a draft that isn't submitted): it is refused; only courses waiting for review, published, taken down or archived open for administrators.
- **Feedback with formatting or links**: shown as plain text, never as markup; a link is shown but not made clickable in email.
- **Very long feedback**: limited to 5,000 characters, with a counter.
- **An instructor removed from a course after submitting it**: the submission stays; notifications go to whoever teaches the course when the decision is made.
- **Local development**: the whole flow, including notifications and emails, works under local development without an AWS account, with review required by default.

## Requirements *(mandatory)*

### Functional Requirements

**Submitting**

- **FR-001**: With review required, a draft course MUST become visible to learners only through an administrator's approval. Publishing a draft directly MUST be refused, whichever client calls it.
- **FR-002**: Any instructor of a draft course MUST be able to submit it for review. Submission MUST apply the same checks as publishing today (at least one visible content item).
- **FR-003**: A course waiting for review MUST behave, for learners, exactly as a draft: not listed, searched, shown publicly, bought or enrolled in.
- **FR-004**: An instructor MUST be able to withdraw a course from review; it MUST return to draft.
- **FR-005**: Instructors MUST be able to keep editing a course while it waits for review.

**Reviewing**

- **FR-006**: Administrators MUST be able to list courses waiting for review, oldest submission first, with title, instructors, price, submission date and the last change since submission.
- **FR-007**: Administrators MUST be able to open any course that is waiting for review, published, taken down or archived, and see everything a learner of that course would see, including every lesson's media, files and quizzes, without enrolling. What they do there MUST NOT be recorded as learner activity (progress, completions, quiz attempts, video positions, discussion posts, analytics).
- **FR-008**: Administrators MUST be able to approve a course waiting for review. Approval MUST publish it at that moment with the same checks and effects as publishing today.
- **FR-009**: Administrators MUST be able to request changes on a course waiting for review, with feedback of 1 to 5,000 characters. The course MUST return to draft.
- **FR-010**: Instructors MUST see the latest feedback, who sent it and when, in the course editor until they resubmit.
- **FR-011**: An administrator MUST NOT be able to decide on, take down or restore a course they teach.
- **FR-012**: Two decisions on the same submission MUST NOT both take effect.

**Taking down**

- **FR-013**: Administrators MUST be able to list courses by state, page by page, and open any course from its link or ID.
- **FR-014**: Administrators MUST be able to take down a published course, or an archived one that was published before, with a reason of 1 to 5,000 characters. Restoring it to published MUST apply the same content check as publishing.
- **FR-015**: A taken-down course MUST NOT appear in the catalogue, search, search suggestions, category pages, public course pages, instructor profiles or the sitemap, and MUST NOT be bought, enrolled in or previewed by anyone not already enrolled.
- **FR-016**: Learners enrolled before a takedown MUST keep the read-only access they have to an archived course, with their progress and certificates.
- **FR-017**: Instructors MUST NOT be able to publish, restore or unarchive a taken-down course themselves. They MUST be able to edit it and submit it for review.
- **FR-018**: Administrators MUST be able to restore a taken-down course; it MUST return to the status it had before the takedown (published or archived).

**Telling people**

- **FR-019**: Instructors of the course MUST get an in-app notification and an email when it is approved, sent back (with the feedback), taken down (with the reason) or restored.
- **FR-020**: Instructors MUST be able to switch each of these notification types' emails off in their notification settings, as for other instructor notifications.
- **FR-021**: The admin home MUST show how many courses are waiting for review and how long the oldest has waited.

**Record and settings**

- **FR-022**: Every submission, withdrawal, decision, takedown and restore MUST be recorded with who did it, when, and any feedback or reason, and MUST be kept for the life of the course. Administrators MUST be able to see a course's full history; instructors MUST be able to see the decisions and feedback on their own course.
- **FR-023**: A per-stage setting MUST decide whether review is required, defaulting to required on every stage, local development included. With it off, instructors MUST publish drafts directly as today; takedown, restore and resubmitting a taken-down course MUST still work.
- **FR-024**: Courses already published when the feature ships, or when review is switched on, MUST stay published.
- **FR-025**: Feedback and reasons MUST be shown as plain text everywhere, including email.

**Platform**

- **FR-026**: Every flow above MUST work under local development without an AWS account.
- **FR-027**: A new design page MUST describe the course lifecycle with review and takedown, and the existing pages that describe publishing MUST link to it.

### Key Entities

- **Course** (existing): gains a review state: draft, waiting for review, published, taken down, archived. A course is visible to learners only when published.
- **Course review event** (new): one entry in a course's review history: a submission, withdrawal, approval, request for changes, takedown or restore, with who did it, when, and any feedback or reason. Kept for the life of the course.
- **Review queue entry** (derived): a course waiting for review, ordered by submission date. Derived from the course and its latest submission, never edited directly.
- **Notification** (existing): gains types for approved, changes requested, taken down and restored, sent to the course's instructors.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: With review required, 0 courses become visible to learners without a recorded approval, checked after every end-to-end test.
- **SC-002**: An administrator can open a waiting course, look through it and approve it or send it back in under 2 minutes for a course of 10 lessons (measured by hand).
- **SC-003**: An instructor sees an administrator's decision in the course editor at once, and has an in-app notification within one minute of the decision.
- **SC-004**: A taken-down course disappears from every learner-facing listing, search and public page within one minute.
- **SC-005**: 100% of decisions, takedowns and restores are in the course's history with who, when and why.
- **SC-006**: Courses published before the feature ships stay published: 0 change to their visibility.

## Assumptions

- Review applies to a course's first publication and to bringing a taken-down course back. Edits to a published course go live without review, as today (live course editing); takedown is the control for them. Re-review of edits is a possible follow-up.
- Administrators are the users in the platform's administrator group. There is no separate reviewer role.
- Telling administrators about new submissions by notification or email is a follow-up: administrators are known only to the sign-in service today, so there is no list of them to send to.
- Automated quality checks (video length, audio level, minimum number of lessons) are out of scope; the administrator judges.
- Suspending an instructor's account, and removing access for learners already enrolled (for example on a legal request), are out of scope. Both belong with the platform's data-rights and audit work (#293).
- A refund for learners of a taken-down course goes through the existing refund flows; this feature doesn't refund anyone automatically.
- The queue is small (tens of courses at a time). It doesn't need search or filters. Finding a course by title among drafts and taken-down courses is a follow-up; until then an administrator opens a reported course from its link.
