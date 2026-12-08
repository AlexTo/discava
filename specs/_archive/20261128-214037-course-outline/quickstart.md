# Quickstart: Checking the Course Outline

**Feature**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md)

## Automated (agent and PR CI)

```sh
pnpm nx run @discava/core-table:test -- --run course-outline        # builder, next lesson, new items, rebuild rounds, invariant
pnpm nx run @discava/events:test -- --run course-outline            # handler: grouping, skipping non-structural changes
pnpm nx run @discava/core-api:test -- --run my-enrolments           # paging, counts, parity with the old algorithm, read bounds
pnpm nx run @discava/student-portal:test -- --run my-learning       # tabs, Show more, de-duplication
pnpm nx run @discava/tooling-agent:invariant-coverage               # the new entity is covered
pnpm nx e2e @discava/e2e                                            # my-learning, my-learning-paging, concurrency/course-outline (PR CI)
```

## Local stack (human)

1. `pnpm dev`, then `pnpm nx run @discava/e2e:seed-local-courses`.
2. Sign in as Bob, enrol in two seeded courses and complete a lesson in one. My Learning shows both cards, with the next lesson.
3. Sign in as Alice (the instructor). Publish a new lesson after Bob's completed one, and rename its module. Within a minute, Bob's card names the new lesson and the new module title.
4. Stop `pnpm dev`, run `pnpm nx run @discava/tooling-local-dev:reset-local-data`, start again and seed. Run `pnpm nx run @discava/tooling-deploy:rebuild-course-outlines`: it reports one line per course and leaves the invariant check passing.

## Deployed stage (human, `discava-development`)

1. Deploy, then run `pnpm nx run @discava/tooling-deploy:rebuild-course-outlines` with the stage's table (FR-014). Every course reports "Rebuilt".
2. With the stage's table in `DISCAVA_DYNAMODB_CORE_TABLE_TABLE_NAME` and AWS credentials set, `pnpm nx run @discava/tooling-deploy:seed-my-learning-load -- --user <student sub>`: 150 courses of 100 lessons and 500 items, enrolled.
3. Sign in as that student. Load My Learning and the signed-in home 100 times each, in a fresh tab each time, timing from navigation to the first card. Record the median, p95 and maximum: every load is under 3 seconds and none errors (SC-001). Choose "Show more" until the end: 150 cards, none twice.
4. In CloudWatch, the `course-outline` failure queue is empty and its alarm is `OK`.
5. `seed-my-learning-load -- --user <student sub> --clean` removes the seeded data, then the analytics rows the stream derived from it. Run it again once the stream queues have drained, to remove any written late. The seed and the clean each keep the stage's stream queues (`course-outline`, `transcript-indexing`) busy for about an hour, so run them on a quiet stage.
