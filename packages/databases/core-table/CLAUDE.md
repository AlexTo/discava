# CLAUDE.md: packages/databases/core-table

Loaded when working in `core-table`. The repo-wide rules are in the root [CLAUDE.md](../../../CLAUDE.md).

Single-table DynamoDB access via ElectroDB; `client.ts` resolves table/client so entities work identically against local (Docker) and deployed DynamoDB.

## Writes

- A write that keeps a rule another API or handler relies on goes in a `core-table` helper every writer calls (e.g. `studentActivityWrites`), with a check in the matching topic file of `helpers/invariants/` (`snapshot.ts` lists the entities it reads); see DEVELOPMENT.md's "Rules That Span Records".
- After changing which code writes the core table, run `pnpm nx run @discava/tooling-agent:entity-writers` and commit the regenerated `core-table/entity-writers.json`; the `Invariant coverage` PR check fails without it.
- Curriculum parents (#1446): every add or restore under a module, lesson or content item claims the parent's next `order` from its `lastChildOrder` in the same transaction, so a draft-course hard delete (`hardDeleteCurriculumNode` in instructor-api) reads the node's `lastChildOrder` before its children and conditions the node's delete, and each lesson's, on it being unchanged. Anything new that adds a child must claim the order too, or that delete can miss it and orphan it; `curriculum-has-parents` in `helpers/invariants/curriculum.ts` catches the result.
- Naming: a `*Writes` function returns transaction items for the caller to run; a verb-named function (`issueCertificate`, `publishNotification`, …) runs its own I/O.

## Features

- Course reviews: `reviewWrites` is the only writer of `review` and `courseRating`; ratings are indexed with the course for search, which sorts by a weighted rating.
- Assignment grading (#102): `assignment-grading.ts` is the only writer of the grade fields, the waiting keys (`waitingCourseId`, `waitingSince`) and `submissionFeedback`; `waitingKeys` is the one place those keys are set or removed.
- Lesson discussions (#280): every write goes through `discussionWrites`, which keeps the counts, accepted answer and queue flags in step. core-api's `discussion` procedures serve students and instructors, instructor-api's `discussion` router the staff queues and moderation.
- Video questions (#591): `videoAnswerWrites` (`helpers/video-question.ts`) is the only writer of `videoAnswerSheet`. It shares the first-record check (`videoFirstRecordCheck`) with `contentItem.complete`, so a learner's first record of a video, a completion or a sheet, counts once in `studentActivityCount`.
- Instructor earnings (#286): `recordSale` and `recordRefund` in `helpers/earning.ts` are the only writers of the earnings records (entries, day summaries and the per-order totals), and `helpers/payout.ts` is the only writer of payouts and of an entry's payout; the `earnings-recording` stream feature calls the first two, the payout run the rest.
- Platform branding: `saveBrand` in `helpers/platform-brand.ts` is the only writer of `platformBrand`; it checks the revision the admin loaded, and the `brand-publishing` stream feature publishes the record as `brand/brand.json`.
