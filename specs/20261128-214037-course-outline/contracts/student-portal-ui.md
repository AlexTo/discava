# Contract: Student Portal

## Signed-in home (`routes/-components/signed-in-home.tsx`)

- Calls `course.myEnrolments({ status: 'active', limit: 4 })`:
  - the first item is the "Welcome back" hero (`ResumeHero`);
  - the next three are the other courses in progress (`OTHER_COURSES`).

  The display is unchanged.
- "Courses to start" leaves out every ID in `enrolledCourseIds`, not only the four cards' courses.
- Loading, empty and error states are unchanged.

## My Learning (`routes/my-learning/index.tsx`)

- **Tabs**: "In progress (n)" and "Completed (n)" take `n` from `counts.active` and `counts.completed` of the first page loaded, so they're exact before every card is loaded.
- **Queries**: each tab is an infinite query on `course.myEnrolments({ status, cursor })` (default `limit` 12). The tab shown first (In progress) loads at once. The Completed tab's first page loads when the tab is first opened, and its count comes from the In progress response until then.
- **"Show more"**: a text-only button under a tab's cards while `nextCursor` isn't null. It loads the next page and appends its cards.
  - While loading, the button is disabled and reads "Loading…".
  - On failure, the existing `ErrorAlert` appears under the cards with the API's message and a retry. The cards already shown stay.
  - Cards are keyed by `courseId`, and an appended card whose `courseId` is already shown is dropped, so no course appears twice in one viewing (FR-002).
- **Certificates**: joined to the cards by `courseId` from `certificate.myCertificates` as today.
- **Empty states and card layout**: unchanged (`course-progress-card.tsx`).
- **Missing outline**: a card whose `nextLesson` is `null` and whose status is `active` keeps today's behaviour. "Continue" links to the course home (`/learn/$courseId/home`) and the card shows no "Continue: <lesson>" line (FR-006).
- **Phone width**: the "Show more" button spans the column like the cards. The e2e scenario's phone-width screenshot covers it.
