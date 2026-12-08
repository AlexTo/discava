# Implementation Plan: Review of Changes to a Published Course

**Branch**: `openhands/issue-1723` | **Date**: 2026-12-08 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/20261208-215708-course-edit-review/spec.md`

## Summary

With review required, a published course's landing page changes, new content and replaced media wait beside what learners see until an administrator approves them. Each waiting change is held on the record it changes:
- a flag on a newly published module, lesson or content item;
- the approved version kept beside a replacement video, file or preview;
- proposed landing values on the course.

Learners' reads skip them through the one visibility rule every learner path already uses. An instructor submits the waiting changes together. They join the existing review queue, and an administrator reads the course with its changes marked in the student portal's reviewer mode. The administrator approves them in one transaction or sends them back with feedback. Everything else an instructor edits still goes live at once, and takedown remains the control for it.

What the existing code showed that the spec could not:

1. **There is one learner visibility rule.** `isShown` and `filterEffectivelyVisible` in core-table are what every learner read, write, progress calculation, outline and free preview uses. Giving them an audience keeps waiting records out of every learner path with one change, and keeps what learners see and what their progress counts in step (research R-2).
2. **The video pipeline already plays a previous version while a replacement transcodes.** Holding a replacement extends "until ready" to "until approved". Files and the course image overwrite in place today, so they gain a kept approved version (R-2).
3. **A course-level approval cutoff can be bypassed** by hiding and showing a parent. A flag that only approval clears can't (R-2).
4. **Approval must fit DynamoDB's 100-item transaction**, so a submission has a size limit that depends on the number of instructors. That is the same kind of limit instructors meet when publishing a large module (R-4).
5. **An administrator enrolled in a course is a learner to core-api.** They can't see waiting changes, so they can't review them (R-6).
6. **A taken-down course is editable and its enrolled learners read it.** Its writes are gated too, or take-down and restore would get round review (R-1).
7. **The #1733 check is skipped for a published course.** `refuseUnseenChanges` only runs for `in_review`. So approval conditions the course and every changed record on `updatedAt <= reviewedUpTo` in the transaction itself, and the pre-check is extended (R-4).
8. **Caption processing stamps `updatedAt` after a video is ready.** A video joins the change set only once its automatic captions are done, or every approval would be refused (R-4).

## Technical Context

**Language/Version**: TypeScript (Node 22 Lambdas, React 19 + Vite portals), pnpm/Nx monorepo

**Primary Dependencies**: tRPC + zod, ElectroDB (`@discava/core-table`), TanStack Router/Query, shadcn. No new dependency

**Storage**: the core table:
- `course` gains `pendingLanding` and `changesSubmittedAt`;
- `module`, `lesson` and `contentItem` gain `awaitingReviewSince`;
- `contentItem` gains `replacementAwaitingReviewSince`, `previousFile` and `previousDurationSeconds`;
- `coursePreview` gains `awaitingReviewSince` and `previousDurationSeconds`;
- `courseReviewQueueEntry` gains `kind`, and `courseReviewEvent` gains four types;
- no new entity or index ([data-model.md](./data-model.md)).

**Testing**:
- vitest per project;
- core-table `helpers/invariants/` with breaking tests;
- portal component tests;
- Playwright e2e in `packages/e2e`, including `src/concurrency/`.

**Target Platform**: AWS Lambda + API Gateway + DynamoDB through the three tRPC APIs and the media and stream Lambdas; `pnpm dev` with the local stand-ins

**Project Type**: web application: serverless backend + three React portals

**Performance Goals**:
- learner reads cost what they cost today: the flag is read with the records they already load;
- submit and approve read the course's curriculum, one collection query, as `course.view` does;
- approval is one transaction.

**Constraints**:
- no scan in a user request;
- approval within 100 items (R-4);
- learners never see a waiting change (SC-001, SC-002);
- `pnpm dev` without AWS (FR-023).

**Scale/Scope**:
- nine new attributes, one new `kind`, four event types, two notification types;
- four core-table transitions, two extended, and four shared helpers for the hold rules (R-13);
- two new and eight extended invariants;
- eight changed and five new instructor-api procedures;
- two new and three changed admin-api procedures;
- about 32 core-api call sites given an audience, four outputs extended;
- four stream or media handlers changed;
- three portals.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design.*

| Principle | Result | Notes |
|-----------|--------|-------|
| I. AWS-native, serverless | Pass | DynamoDB, the existing Lambdas, S3 and the existing cleanup scheduler. Nothing new |
| II. Generators first | Pass | No new project, Lambda or construct. T001 confirms no generator applies (R-12) |
| III. Everything runs locally | Pass | Review is required under `pnpm dev`. The local transcode stand-in runs the same `applyTranscodeOutcome`, so holding a replacement works locally. Notifications and email use the existing local pipeline |
| IV. Layered tests | Pass, planned | Unit tests for the audience rule, the change set and its limit, each transition and its races, each gated write and undo, the held transcode, and each portal. Two new invariants and six extended, each with a breaking test. A new e2e scenario `course-change-review` and a concurrency test (approve against an instructor's edit or undo). Impact check below |
| IV (shared writes) | Pass | The hold rules span instructor-api, events and core-table. They are core-table helpers every writer calls (R-13), with invariants |
| V. Single-table via ElectroDB | Pass | Attributes on existing entities, no new index. Access patterns A1 to A3 are key queries. Stream features: no registration changes, but four handlers' change tests are extended (R-8) |
| VI. Secure by default | Pass | Learners can't ask to see waiting content. The audience comes from the server's access check, not the request. admin-api procedures are `adminProcedure`. An administrator can't decide on a course they teach or are enrolled in |
| VII. Change freely before launch | Pass | `courseReviewQueueEntry.kind` is required, and development data is fixed by hand. Outputs change outright |
| VIII. Repo conventions | Pass | `core-table/src/helpers/course-review.ts`, `helpers/course-landing-change.ts`, `helpers/invariants/course-review.ts` and `media.ts`; text-only buttons; e2e `screenshot()`s; docs in English; UI rules below |

Re-checked after Phase 1 design: unchanged.

### Impact check (constitution IV)

See [data-model.md](./data-model.md) "Impact check". In short:
- Curriculum visibility gains a state learners don't see. `published-at-set` is extended. The outline and progress invariants follow the learner audience, and T005 tests each with a waiting record.
- The four media invariants that assume one played version once `ready` are extended for a held replacement.
- The queue and event invariants are extended for `kind` and the new types.
- `studentActivityCount`, enrolments and orders are untouched: learners can't reach a waiting record.

## UI Rules

Rules from [packages/websites/CLAUDE.md](../../packages/websites/CLAUDE.md) this feature touches, and what meets each:

| Area | Rule it touches | Shared component to use |
|------|-----------------|-------------------------|
| Changes bar, feedback banner | State in visible text, not only colour; feedback is plain text that breaks long words | `Alert`, `whitespace-pre-line`, `break-words` |
| Submit, Withdraw, Undo change, Approve changes | A running action is a `PendingButton`; the result is in a status region; focus goes back to the trigger | `PendingButton`, `StatusMessage`, `useReturnFocus` |
| Submit over the limit; an administrator who teaches or is enrolled | Unavailable actions say why in visible text | plain text beside the control |
| "Waiting for review", "New", "Replaced" badges | Visible text | the editor's existing `Badge` |
| Current and proposed landing values | Two columns stack below `sm`, each labelled | the table pattern of `reviews-screen.tsx` |
| Approved-version toggle in reviewer mode | A labelled control, keyboard reachable | `Switch` with a `Label` |
| Failed loads and `CONFLICT`s | "Try again"; messages through `apiErrorMessage`; a conflict refreshes | `ErrorAlert onRetry`, `apiErrorMessage` |

## Project Structure

### Documentation (this feature)

```text
specs/20261208-215708-course-edit-review/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── instructor-api-course-changes.md
│   ├── admin-api-course-changes.md
│   ├── core-api-audience.md
│   └── portals-ui.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/databases/core-table/src/
├── entities/course.ts, module.ts, lesson.ts, content-item.ts, course-preview.ts   # new attributes
├── entities/course-review-event.ts, course-review-queue-entry.ts                  # types, kind
├── helpers/curriculum.ts                       # audience
├── helpers/course-review.ts                    # change set, limit, change transitions
├── helpers/course-landing-change.ts            # new: pendingLanding writes
├── helpers/course-review-gate.ts, curriculum-publish.ts, media-hold.ts   # new: shared hold rules (R-13)
├── helpers/caption-tracks.ts                   # per-version track cap
├── helpers/student-activity.ts, discussion.ts  # learner-write conditions
├── helpers/course-landing.ts                   # calls it when gated
├── helpers/notification-types.ts               # two types
├── helpers/course-outline-stream.ts            # change test
└── helpers/invariants/{curriculum,course-review,media,snapshot}.ts
packages/common/server-utils/src/media-keys.ts  # audience for playable versions
packages/apis/instructor-api/src/               # gated writes, submit/withdraw/undo, course.view
packages/apis/admin-api/src/                    # approveChanges, sendBackChanges, list/get
packages/apis/core-api/src/                     # audience at each call site, reviewer outputs
packages/events/src/                            # media/transcode-outcome.ts, progress/, search/
packages/websites/{instructor,admin,student}-portal/src/
packages/e2e/src/                               # scenarios/course-change-review.e2e.ts, concurrency/
docs/src/content/docs/en/design/                # course-review.mdx, live-course-editing.mdx
```

**Structure Decision**: no new project. Every change lands in the package that owns that layer today.

## Complexity Tracking

No constitution violations.
