# @discava/e2e

End-to-end tests for Discava (#3). [Playwright](https://playwright.dev) drives the portals in Chromium against the whole local stack from `pnpm dev`: the portals, the three APIs and the event runner, with DynamoDB local, S3Mock, ElasticMQ, OpenSearch and the local OIDC server standing in for AWS. Nothing calls AWS.

They check what unit tests can't, because unit tests mock the table and the other services:
- a portal and an API working together;
- one API's writes reaching another;
- background work like progress recalculation;
- the sign-in flow.

## Running them

You need Docker running and Playwright's Chromium installed once:

```sh
pnpm --filter @discava/e2e exec playwright install chromium
```

Then:

```sh
pnpm nx e2e @discava/e2e                     # headless, reusing a running `pnpm dev`, or starting one
pnpm nx e2e @discava/e2e --configuration=ui  # Playwright's UI mode, for writing and debugging tests
pnpm nx e2e @discava/e2e -- learn            # only the scenarios whose file matches "learn"
```

If `pnpm dev` is already running, the tests use it. Otherwise Playwright starts it, waits for every service to answer (see `src/global-setup.ts`), and stops it, and its containers, afterwards. In CI it always starts a fresh one.

When a test fails, its trace, screenshots and video are kept in `dist/packages/e2e/test-results/`. Open a trace with `pnpm --filter @discava/e2e exec playwright show-trace <path>/trace.zip`. In CI the suite is split over twelve runners (`E2E_SHARD=2/12 pnpm nx e2e @discava/e2e` runs one slice locally), and each uploads an `e2e-results-<n>` artifact. Files are dealt out so each runner gets about the same run time, from the seconds per file in `shard-durations.json`; a file not listed there counts as a typical one, so the list only needs refreshing (from a CI run's log) when the slices drift apart.

## Screenshots for the pull request

A scenario for a user-visible change calls `screenshot(page, 'controls paused')` (from `helpers/screenshots.ts`) at the states a reviewer would otherwise open `pnpm dev` to look at. Files land in `dist/packages/e2e/screenshots/<scenario>/NN-name.png`. In CI each runner uploads them as an `e2e-screenshots-<n>` artifact, and the `E2E screenshots` job keeps one comment on the pull request (updated in place on every push, not a new comment each time) with a link to the run's artifacts. It lists first the pictures whose `screenshot(` call the pull request adds, matched by scenario file and literal name, and folds the pictures of scenarios that were already there. The `UI Screenshots` job in `pr-checks.yml` fails a pull request that changes portal or `common-shadcn` markup or styles without adding a `screenshot(` call to a scenario; a maintainer applies the `no-ui-screenshots` label when there is nothing to look at, then re-runs that job (it reads the labels when it runs). Take them after an `expect` on what shows, so the picture is of a settled page.

## Writing a scenario

One file per user-facing flow, in `src/scenarios/`, named `*.e2e.ts`. Build it from the helpers in `src/helpers/`:

- `test.ts`: `test` and `expect`. Import them from here, not from `@playwright/test` (see "Table invariants" and "Focus guard" below). It merges the fixtures in `table-invariants.ts` and `focus-guard.ts`.
- `users.ts`: `signIn`; `newUser` for a fresh user through the local OIDC page's "Someone else" form; `testUser` for Alice, Bob, Dan or Carol; `uniqueName` for course titles and the like.
- `instructor-portal.ts`:
  - building: `createCourse`, `addModule`, `addLesson`, `addTextItem`, `addVideoItem`, `addFileItem`, `addQuiz`, or all at once with `createPublishedCourse`;
  - checking and publishing: `expectVideoPreviewToPlay`, `publishCourse`;
  - changing a published course: `hideItem`, `publishItem`, `archiveItem`, `restoreItem`, `moveItemUp`;
  - the course image: `setCourseImage`, `removeCourseImage`, `courseImagePreview`.
- `student-portal.ts`:
  - getting in: `openCourse`, `searchWithSiteSearch`, `enrol`, `startFirstLesson`;
  - in a lesson: `lessonItem`, `lessonVideo`, `downloadLessonFile`, `markItemDone`, `takeQuiz`;
  - the result: `expectCourseCompleted`;
  - after an instructor's change, or a page loaded before background work finished: `expectAfterReloads`.
- `images.ts`: the test images, `publicMediaImages`, and `expectImageLoaded`, which checks an image really loaded.
- `video.ts`: `expectToPlay`, which checks a `<video>` really plays, and `THREE_SECOND_VIDEO`, the test video.
- `files.ts`: `WORKSHEET_PDF`, the test file for file items.
- `portals.ts`: where everything runs.
- `discussion.ts`: steps for lesson discussions, a course with a visible lesson, enrolled students, `ask`, `reply` and `readThread`. For `scenarios/discussion.e2e.ts`, `scenarios/discussion-instructor.e2e.ts` and `concurrency/discussion-counters.e2e.ts`.
- `api.ts`: `apiUser`, a new user signed in on the local OIDC server without a browser, with a typed client for each API; and setup steps such as `createPublishedCourseViaApi` and `createCaptionedVideoViaApi`. For `src/concurrency/` and scenarios that only need data to exist.
- `earnings.ts`: a priced course, students who buy it on the Stripe stand-in, refunds, the payout run and reading the Earnings page's report. For `scenarios/earnings.e2e.ts` and `concurrency/earnings-recording.e2e.ts`.
- One file per feature for the rest (`announcement.ts`, `assignment.ts`, `captions.ts`, `catalogue.ts`, `certificate.ts`, `notification.ts`, `public-pages.ts`, `review.ts`, `router.ts`, `wait-for-analytics.ts`, …): check there before writing a step.

Fixtures go in `src/files/`: `three-seconds.mp4`, a 39 KB, 3-second H.264/AAC clip of colour bars with a moving counter, two small 1600×900 JPEGs for course images, and `worksheet.pdf`, a 596-byte one-page PDF. The video and images are made with ffmpeg, the commands in `src/helpers/video.ts` and `src/helpers/images.ts`; the PDF is written by hand (see `src/helpers/files.ts`). Keep fixtures synthetic and small, never real course material.

Add a helper when a step will be reused, and keep each one waiting for what it did to show, so the next step starts from a settled page. Find elements by role and accessible name, as a user would (`getByRole('button', { name: 'Publish' })`), rather than by CSS. If something has no accessible name, that's worth fixing in the portal too.

## Concurrent requests

The scenarios do one thing at a time, as a person in one tab does, so they never make two requests race. `src/concurrency/` does (#71). Its tests call the APIs directly and fire the same request several times at once, as two tabs or a double click would:
- a student completing items or submitting a quiz;
- an instructor adding modules, lessons or items;
- a course archived while a student is completing an item.

Each test checks what the callers were told. The table-invariants fixture then checks the table they left behind. Add a test here when a write could race another, for example a new procedure that reads a value and then writes based on it.

## Data

The tests run against whatever local data there is, and never reset it:

- **Anything that writes** uses a new user and unique names, so scenarios don't see each other's data or yours, and can run again without cleaning up.
- **The fixed test users** (Alice, Bob, Dan, Carol) are shared with whoever uses the local stack, so scenarios only read as them.

Locally, each run leaves its users and courses behind. `pnpm nx run @discava/tooling-local-dev:reset-local-data` clears everything (stop `pnpm dev` first).

## Table invariants

After every scenario, the core table must still keep the rules in `@discava/core-table`'s `helpers/invariants/` (#57): every course has an instructor, quiz summaries agree with their attempts, progress matches completions, and so on. `test` from `test.ts` checks them automatically. A scenario fails if it leaves a violation that wasn't there when it started, so older local data can't fail a run. The check waits up to 30 seconds for the progress recalculation to catch up.

## Focus guard

`test` also merges in `focus-guard.ts`: after each scenario, no key press (Enter, Space, Escape, Delete, Backspace) or click on a focusable element may have left focus on `<body>` once the page settled (the DOM quiet for 400 ms and nothing animating, at most 5 seconds). Navigations (where `RouteAnnouncer` moves focus), clicks on the page background and keys pressed while focus was already on `<body>` don't count. A failure lists each action, the element and the URL. While a known case is tracked by an open issue, opt out of that case with an annotation naming the issue and the buttons (or other controls) whose loss it excuses. Any other loss in the scenario still fails it, and the annotation goes when the issue is fixed:

```ts
test('removes a row', { annotation: { type: 'known-focus-loss', description: '#1397 Delete row' } }, async ({ page }) => {
```

When one fails, the message names the rule and the record. To check the whole local table yourself, with `pnpm dev` running:

```sh
LOCAL_DEV=true pnpm exec tsx -e "import('@discava/core-table').then(async (t) => console.log(t.checkTableInvariants(await t.loadTableSnapshot(await t.createCoreTableService()))))"
```

## Background work

Some results arrive a few seconds after the action that caused them. For example, course progress comes from the core table's stream, through the event runner's progress recalculation. Wait for the result itself, with a timeout long enough for the background work (see `expectCourseCompleted`), rather than sleeping for a fixed time. Don't reload to make it appear: the portals are meant to pick it up by themselves, and the test should fail if they stop.
