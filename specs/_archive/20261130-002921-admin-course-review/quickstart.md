# Quickstart: Checking Admin Course Review

**Feature**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md)

## Automated (agent and PR CI)

```sh
pnpm nx run @discava/core-table:test -- --run course-review          # state, transitions, races, invariants
pnpm nx run @discava/instructor-api:test -- --run course             # publish refusal, submit, withdraw, archive/restore guards
pnpm nx run @discava/admin-api:test -- --run course                  # list, get, queue summary, decisions, self-review refusal
pnpm nx run @discava/core-api:test -- --run course-access            # reviewer reads, writes refused, every procedure sorted
pnpm nx run @discava/admin-portal:test
pnpm nx run @discava/instructor-portal:test -- --run course
pnpm nx run @discava/student-portal:test -- --run reviewer
pnpm nx run @discava/tooling-agent:invariant-coverage
pnpm nx e2e @discava/e2e                                             # course-review, phone-width, concurrency/course-review (PR CI)
```

## Local stack (human)

Earlier runs and the e2e suite leave courses waiting in the local queue, so the checks below don't assume an empty queue.

1. `pnpm dev`, then `pnpm nx run @discava/tooling-deploy:backfill-course-review-events --output-style=static` (local table). It reports "Backfilled" or "Already recorded" per published course, then a summary line. Without `--output-style=static`, Nx can hide the per-course lines.
2. Sign in to the instructor portal as Alice. Create a course with one lesson and a video. "Publish" is replaced by "Submit for review". Submit it: the badge reads "Waiting for review".
3. Sign in to the student portal as Bob. The course is not in the catalogue or search, and its `/learn/<id>` page is not found.
4. Sign in to the admin portal as Carol.
   - The home page's count of courses waiting for review has gone up by one.
   - Open Courses: the course is in the queue, which lists the oldest submission first.
   - Sign in to the student portal as Carol too: the course's landing page is public and doesn't ask her to. Back in the admin portal, open the course, then "Open as a learner": the student portal shows the reviewer banner. Play the video, open every item.
   - Check no completion or video position was saved: the course's card on Alice's `/dashboard` reads "No activity yet".
5. Back in the admin portal, "Request changes" with two lines of feedback. As Alice, the editor shows the feedback, and the bell and the local email outbox have the notification. Edit, then resubmit.
6. As Carol, approve. The course is published: as Bob, find it in search, enrol and complete a lesson. A video item is completed with "Mark as done", not by watching it.
7. As Carol, take it down with a reason.
   - As Bob, the course is read-only and marked archived, and search no longer finds it.
   - As Alice, the editor shows the reason. Archive and Restore are gone. Submit for review is there.
8. As Carol, restore. The course is back in search. Every step is in the course's history in both portals.
9. Take screenshots of each step at 375px and 1440px to `tmp/screenshots/pr-<number>/`.

## Deployed stage (human, `discava-development`)

1. Deploy, then run the backfill against the stage's table: with AWS credentials for the stage's account, set `DISCAVA_DYNAMODB_CORE_TABLE_TABLE_NAME` to the stage's core table (`discava-development-Data-CoreTable…`), and run the command of local step 1. Every published course reports "Backfilled" or "Already recorded".
2. Repeat local steps 2 to 8 on the stage's portals (the domains in its `…_PORTAL_DOMAIN_NAMES` settings, see `stages.config.ts`) with the stage's test users (`$DISCAVA_INSTRUCTOR_USERNAME`, `$DISCAVA_STUDENT_USERNAME`, `$DISCAVA_ADMIN_USERNAME`) in place of Alice, Bob and Carol. Real Cognito sign-in in the student portal works for the administrator, and the video plays through CloudFront cookies in reviewer mode.
3. The emails for "changes requested" and "taken down" arrive with the feedback and reason as plain text. The stage has no local outbox: SES sends them to the test instructor's own address, which must be verified while the account is in the SES sandbox, so check that inbox.
