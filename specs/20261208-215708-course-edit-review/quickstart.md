# Quickstart: Checking Review of Changes to a Published Course

**Feature**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md)

## Automated (agent and PR CI)

```sh
pnpm nx run @discava/core-table:test -- --run course-review curriculum media   # audience rule, change set, transitions, invariants
pnpm nx run @discava/common-server-utils:test -- --run media-keys               # learner vs reviewer version
pnpm nx run @discava/instructor-api:test -- --run course module lesson content-item course-preview
pnpm nx run @discava/admin-api:test -- --run course
pnpm nx run @discava/core-api:test -- --run course-access course content-item
pnpm nx run @discava/events:test -- --run transcode-outcome progress-recalculation transcript
pnpm nx run @discava/instructor-portal:test -- --run course
pnpm nx run @discava/admin-portal:test
pnpm nx run @discava/student-portal:test -- --run reviewer
pnpm nx run @discava/tooling-agent:invariant-coverage
pnpm nx e2e @discava/e2e                                                         # course-change-review, concurrency (PR CI)
```

## Local stack (human)

With `pnpm dev` running and review required (the default):

1. As Alice, create a course with a lesson, submit it, approve it as Carol, and enrol Bob.
2. As Alice, add a module with a lesson and a text item, and publish the module. As Bob, check that the course page, the outline and `/learn/<id>` don't show it.
3. As Alice, change the course's title and image, and replace a lesson video. As Bob, check that the old title, image and video are still what he sees, in the catalogue and search too. Wait for the replacement to finish processing.
4. As Alice, submit the changes. As Carol, open the admin home: the count includes it. Open the queue: the course is labelled "Changes".
5. As Carol, open the course, then **Open as a learner**. Check the "New" and "Replaced" badges, play both versions of the replaced video, and see the proposed title beside the approved one.
6. As Alice, fix a typo in the new lesson's text. As Carol, approve: it is refused as changed since you opened it. Reload and approve.
7. As Bob, check within a minute that the new module, title, image and video are what he sees, and that his progress counts the new lesson. Search finds the new title.
8. Repeat 2 to 4, then as Carol **Request changes** with feedback. Check that Alice sees it in the editor, a notification and the inbox (`http://localhost:2024/inbox`), and that Bob's view didn't change. As Alice, **Undo change** on the title, resubmit, and withdraw.
9. Run `DISCAVA_COURSE_REVIEW_SETTINGS_REQUIRED=false pnpm dev`, change the title of a published course, and check that Bob sees it at once.

Save screenshots of each step at 375px and 1440px to `tmp/screenshots/pr-<number>/`.

## Deployed stage (human)

After the last PR deploys to `discava-development`:

1. Replace a lesson video on a published course and check that a learner keeps playing the old one through CloudFront cookies after the new one is ready, until approval. After approval, the old version's files are removed after the cookie lifetime, as today.
2. Check the two emails' plain-text feedback and that their preferences switch them off.
