# Feature Specification: A Precomputed Course Outline, So My Learning Costs the Same for Any Number of Courses

**Feature Branch**: `20261128-214037-course-outline` (spec only; implementation PRs branch from `main`)

**Created**: 2026-11-28

**Status**: Draft

**Input**: User description: "A per-course outline read model so My Learning stops reading every course's whole curriculum on every request. Discava is open source and deployed by others for real traffic, so it must cost the same for a student with 3 courses or 300, and for courses of any size."

**Parent issue**: #1272 (replaces #1130)

**Design page**: [`design/progress-and-completion`](../../../docs/src/content/docs/en/design/progress-and-completion.mdx) ("Reading progress" gains the outline and paging)

## Clarifications

### Session 2026-11-28

Resolved without asking, using the recommended defaults (non-interactive run). The maintainer confirmed all of them in review of this pull request on 2026-11-29, together with the decision to keep outlines current asynchronously from the table's stream (research R-2).

- Q: How soon after an instructor changes a course must a learner's cards show it? → A: Within one minute. Cards may lag a change by seconds, as course progress already does after a completion. A change is never lost.
- Q: How many cards does a page show, and where does paging appear? → A: My Learning shows the 12 most recently active courses per tab, with a "Show more" button that adds the next 12. The signed-in home looks the same as today: the course last active in, plus up to 3 other courses in progress.
- Q: Must the tab counts ("In progress (n)", "Completed (n)") stay exact when the list is paged? → A: Yes. They count every enrolment, not only the cards loaded so far.
- Q: What scale must a deployment handle on day one? → A: A learner with 150 courses, each with up to 100 lessons and 500 content items. The work for a page must not grow beyond that, and nothing in the design may stop at a lower number.
- Q: What does a card show for a course whose outline isn't ready yet (moments after a change, or before an operator has built outlines for existing courses)? → A: The card still appears, with the course's title, image and progress, and its "Continue" button opens the course's home page instead of a lesson, as a card with no next lesson does today. The page never fails because one course's outline is missing.

## User Scenarios & Testing *(mandatory)*

My Learning and the signed-in home are where a learner picks up where they left off. Today each visit rebuilds every course card from scratch: for every course the learner is enrolled in, the platform reads that course's whole curriculum, every module, lesson and content item, including their content, all at once. The cost grows with the number of courses times the size of each one. A learner with 94 courses on `discava-development` already gets an error every time (#1130). Discava is deployed by other people for schools and companies, where long courses and learners with many of them are normal, and the operators of those deployments can't change how the page reads its data.

This feature keeps a small, precomputed outline of each course: its modules and lessons in order, and which content items each lesson shows. My Learning reads only the outlines of the cards it shows, one page at a time.

### User Story 1 - A learner with many courses opens My Learning quickly, every time (Priority: P1)

A learner enrolled in 150 courses, some of them long, opens My Learning. Within 3 seconds they see their 12 most recently active courses in progress, each with its progress and the lesson to continue with. The tabs say how many courses are in progress and completed in total. "Show more" adds the next 12. The signed-in home shows the course they were last active in and up to three others, just as quickly.

**Why this priority**: This is the failure being fixed. Today the page errors for this learner and gets slower with every course anyone adds.

**Independent Test**: Seed a learner with 150 enrolments in courses of 100 lessons and 500 items each. Open My Learning and the home page: both show their first cards in under 3 seconds, with exact tab counts. Choose "Show more" until every in-progress course is shown: each appears once, in order of recent activity. Repeat 100 times: no error.

**Acceptance Scenarios**:

1. **Given** a learner with 150 courses in progress, **When** they open My Learning, **Then** the 12 most recently active appear within 3 seconds and the tab reads "In progress (150)".
2. **Given** that page, **When** they choose "Show more", **Then** the next 12 courses by recent activity are added below, with no course shown twice, until all 150 are shown and the button goes away.
3. **Given** a learner with 3 courses, **When** they open My Learning, **Then** all three appear and there is no "Show more" button.
4. **Given** a learner with 150 courses, **When** they open the signed-in home, **Then** it shows the course they were last active in and up to three other courses in progress within 3 seconds, and "Courses to start" leaves out every course they're enrolled in, not only those shown.
5. **Given** a learner with 120 completed courses and 30 in progress, **When** they open the Completed tab, **Then** it reads "Completed (120)" and shows the 12 most recently active completed courses, with "Show more".

---

### User Story 2 - Every card stays as accurate as today, and follows the instructor's changes (Priority: P1)

Each card shows exactly what it shows today: the course title, image and description, archived status, progress, "Continue: <lesson>" with the lesson's module and number, "Review" for a completed course, and "N new items" with "See what's new" when items were added to lessons the learner had finished. When an instructor publishes a new lesson, hides or deletes one, renames a module or lesson, or reorders them, the learner's cards show it within a minute.

**Why this priority**: A fast page that points a learner at the wrong lesson, or misses new items, is worse than a slow one. Stories 1 and 2 ship together.

**Independent Test**: With the same data, compare every card's fields under this feature to what today's page returns: they match. Then, as the instructor, publish a lesson after the learner's last completed one, rename the next lesson's module, reorder two lessons, hide the next lesson, and add an item to a completed lesson; after each, reload the learner's My Learning within a minute and see the change.

**Acceptance Scenarios**:

1. **Given** any learner and course data, **When** My Learning loads, **Then** every field of every card shown equals what today's page shows for that course.
2. **Given** a learner who completed lessons 1 to 3, **When** the instructor publishes a new lesson between lessons 3 and 4, **Then** within a minute the card's "Continue" names the new lesson.
3. **Given** the next lesson's module is renamed, or two lessons are reordered, **Then** within a minute the card shows the new module title, or the lesson that now comes first.
4. **Given** the next lesson is hidden, archived or deleted, **Then** within a minute the card names the following visible lesson, or shows "Review" if none is left unfinished.
5. **Given** a completed course, **When** the instructor adds two visible items to a lesson the learner had completed, **Then** within a minute the card shows "2 new items" and "See what's new".
6. **Given** the learner leaves a course, or is refunded, **Then** it disappears from My Learning and the tab counts drop by one, as today.

---

### User Story 3 - A deployment's cost per page doesn't grow with its learners' courses (Priority: P2)

An operator runs Discava for an organisation whose learners take many long courses. The work the platform does to show one page of My Learning, and what that costs them, stays the same whether a learner has 3 courses or 300, and whether courses have 20 items or 500. When the operator upgrades a deployment that already has courses, a documented one-off step builds the outline of every existing course.

**Why this priority**: The P1 stories make the page work at today's limits; this story makes the cost stay flat as a deployment grows, which is the reason for building the outline now rather than capping the current reads.

**Independent Test**: In automated tests, count the stored data read to build one page for a learner with 12 courses and with 150, and for courses of 20 items and of 500: the amounts are the same within 10%. On a copy of `discava-development`'s data with no outlines, run the documented step, then check that every course has an outline matching its curriculum.

**Acceptance Scenarios**:

1. **Given** two learners with 12 and 150 courses of the same size, **When** each loads the first page, **Then** the stored data read differs by no more than reading the longer list of enrolments itself.
2. **Given** two learners whose first-page courses have 20 and 500 items each, **When** each loads the first page, **Then** the stored data read differs only by the size of the outlines, not by the size of the items' content.
3. **Given** a deployment upgraded with existing courses and no outlines, **When** the operator runs the documented step, **Then** every course gets its outline and every card shows its next lesson.

---

### Edge Cases

- **An outline isn't ready yet** (a change moments ago, or an upgraded deployment before the one-off step): the card appears with title, image and progress, and "Continue" opens the course's home page; the page doesn't fail.
- **Two instructors change the same course at once**, or changes arrive out of order: the outline always ends up matching the course as it is after the last change.
- **A course is archived**: its cards stay, marked as today. A draft course, or one that no longer exists, never appears.
- **A learner's activity changes while they page through** (they finish a lesson in another tab): within one viewing no course appears twice; the moved course takes its new place on the next visit.
- **A course has no visible lesson left**: the card shows no next lesson ("Review" if completed), as today.
- **A lesson with no visible items**: chosen as the next lesson if it is the first unfinished one, as today; this feature doesn't change which lesson is next.
- **A very large course** (100 lessons, 500 items): its outline stays well within what one stored record can hold, so outlines never fail to build because of course size.
- **A learner with no enrolments**: the empty states are unchanged.
- **The outline rebuild fails** (a fault in the background process): the change is retried, failures go to the platform's failure queue with an alarm, as for other background work, and the cards show the last good outline until it succeeds.
- **Local development**: outlines are built and kept up to date under local development, with no AWS account.

## Requirements *(mandatory)*

### Functional Requirements

**What learners see**

- **FR-001**: My Learning and the signed-in home MUST show, for each card, the same information as today: course title, description, image, archived status, completion status, progress percentage, the next lesson with its title, module title and module number, and the number of new items in completed lessons.
- **FR-002**: My Learning MUST list each tab's courses most recently active first (last activity, or the enrolment date when there is none), 12 at a time, with a "Show more" button while more remain; within one viewing no course may appear twice.
- **FR-003**: The tab counts MUST count every enrolment in that state, whether or not its card is loaded.
- **FR-004**: The signed-in home MUST show the course last active in and up to three other courses in progress, as today, and "Courses to start" MUST leave out every course the learner is enrolled in.
- **FR-005**: Dropped enrolments and draft or missing courses MUST NOT appear; archived courses MUST appear as today.
- **FR-006**: A card whose course outline isn't available MUST still appear with title, image and progress and a link to the course, and MUST NOT fail the page.

**Speed and cost**

- **FR-007**: For a learner with 150 enrolments in courses of up to 100 lessons and 500 items, the first page of My Learning and the signed-in home MUST load within 3 seconds and MUST NOT fail.
- **FR-008**: The stored data read to build one page MUST NOT grow with the content of the learner's other courses, nor with the content of the items in the courses shown. Only reading the learner's list of enrolments may grow with how many they have.
- **FR-009**: The work to keep outlines current MUST grow with how often instructors change courses, not with how many learners are enrolled in them.

**Keeping outlines correct**

- **FR-010**: Every course MUST have an outline that, within one minute of any change to its modules, lessons or content items (adding, publishing, hiding, renaming, reordering, archiving, restoring or deleting), matches the course as it is.
- **FR-011**: Concurrent or out-of-order changes MUST NOT leave an outline matching an older state of the course.
- **FR-012**: An automated check MUST confirm, after every end-to-end test, that each course's outline matches its curriculum.
- **FR-013**: A failed outline update MUST be retried, and one that keeps failing MUST be kept for replay with an alarm, like the platform's other background work.
- **FR-014**: The platform MUST provide a documented one-off step that builds the outline of every existing course, for development data and for deployments upgraded from a version without outlines.

**Platform**

- **FR-015**: Every flow above MUST work under local development without an AWS account.
- **FR-016**: The progress and completion design page MUST describe the outline, how it is kept current, paging, and the one-off step.

### Key Entities

- **Course outline** (new): a compact summary of one course's structure: the modules and lessons learners can see, in course order, with their titles, and the content items learners can see in each lesson. Hidden, archived and deleted parts of the course are left out. One per course. Derived from the course's curriculum, never edited directly.
- **Enrolment** (existing): a learner's place in a course, with its status, progress percentage and last activity. Its list, for one learner, decides the order and the tab counts.
- **Lesson progress** and **item completion** (existing): what the learner has completed, used with the outline to find the next lesson and new items.
- **Course** (existing): its title, description, image and status, shown on the card.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A learner with 150 enrolments in courses of 100 lessons and 500 items sees the first page of My Learning, and the signed-in home, in under 3 seconds, with no error in 100 consecutive loads.
- **SC-002**: The stored data read for one page differs by less than 10% between a learner with 12 courses and one with 150, and between first-page courses of 20 items and of 500 (measured in automated tests).
- **SC-003**: For the same data, 100% of card fields match what the page showed before this feature (measured in automated tests across every card state).
- **SC-004**: In every end-to-end check, an instructor's change to a course shows on the learner's card within one minute.
- **SC-005**: After the one-off step on an upgraded deployment, 100% of courses have an outline that matches their curriculum.

## Assumptions

- Course progress already updates a few seconds after a completion, so learners and instructors are used to cards trailing a change briefly; the one-minute bound matches that.
- A course's title, description and image are set when it is created and can't be renamed today; if renaming is added later, the card reads them from the course itself, so it stays correct.
- The learner's list of enrolments is small per entry (a few hundred bytes), so reading it in full is acceptable even for hundreds of courses; it decides the order and the tab counts.
- Other pages that read a whole curriculum (the course page, progress recalculation, transcript search access) are out of scope. They may read the outline later.
- The certificates shown in My Learning are loaded as today and are out of scope.
- Cleaning up the 98 leftover enrolments of the student test account on `discava-development` is a separate one-off data fix, not part of this feature.
