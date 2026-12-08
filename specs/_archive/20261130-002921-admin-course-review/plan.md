# Implementation Plan: Admin Course Review Before Publishing

**Branch**: `20261130-002921-admin-course-review` | **Date**: 2026-11-30 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/_archive/20261130-002921-admin-course-review/spec.md`

## Summary

A course's first publication goes through an administrator. The instructor submits a draft; it stays a draft, and a queue entry records it. An administrator opens it in the student portal's own course player, read-only, then approves it or sends it back with feedback. Approval runs today's publish transaction. Administrators can also take a published or archived course down. That makes it an archived course with a `takedown` record, which learners already experience as read-only and new learners can't find or buy. Only an administrator brings it back. Every step is one core-table transaction that writes the course, an append-only history event, the queue entry and the instructors' notifications together. A per-stage setting, on by default everywhere, decides whether instructors may still publish directly.

What the existing code showed that the spec could not:

1. **"Waiting" can stay a draft, and "taken down" can be an archive.** About 40 checks treat anything but `published` as invisible. The draft-only editing paths and the archived learner behaviour (read-only, on My Learning, refund of late checkouts) are exactly what the spec asks for. Two optional attributes on `course` carry the review state, with no new `status` value. A new value would have broken closed output enums and silent "Draft" fallbacks in at least ten places (R-1).
2. **The instructor's restore is a bypass.** `restoreCourse` sends an archived course back to `published` whenever `publishedAt` is set, and `archiveCourse` works from any state. Both get guards (R-4).
3. **The student player already renders everything a reviewer needs.** core-api already has the caller's groups. So reviewing is a read-only "reviewer" role on the read procedures, not a second course reader in the admin portal (R-5). Several read procedures share an access helper with writes, so each helper gets an explicit read or write mode. The landing page is a public operation that can't see who calls it, so reviewers get their own signed-in read of it.
4. **Administrators can't be listed.** They exist only as a Cognito group, and the notification settings page lists every type to every user. The spec was amended: administrators learn about waiting work from the admin home, and notifying them is a follow-up (R-7).
5. **The e2e suite publishes in 39 files.** With review on locally, every publishing helper goes through review (R-9).

## Technical Context

**Language/Version**: TypeScript (Node 22 Lambdas, React 19 + Vite portals), pnpm/Nx monorepo

**Primary Dependencies**: tRPC + zod, ElectroDB (`@discava/core-table`), TanStack Router/Query, shadcn. No new dependency

**Storage**: the core table:
- `course` gains `submittedForReviewAt` and `takedown`;
- new entities `courseReviewEvent` (course partition, outside `curriculum`) and `courseReviewQueueEntry` (one fixed partition);
- no new index ([data-model.md](./data-model.md)).

**Testing**:
- vitest per project;
- core-table `helpers/invariants/` with breaking tests;
- portal component tests;
- Playwright e2e in `packages/e2e`, including `src/concurrency/`;
- construct and stack tests with `synth`.

**Target Platform**: AWS Lambda + API Gateway + DynamoDB through the three tRPC APIs; `pnpm dev` with the local stand-ins

**Project Type**: web application: serverless backend + three React portals

**Performance Goals**:
- each admin list or queue page is one key query plus one batch get;
- the queue summary is one query of a partition of tens of items;
- reviewer reads cost what a learner's reads cost.

**Constraints**:
- no scan in a user request;
- every transition in one transaction under DynamoDB's 100-item limit;
- nothing a reviewer does writes learner records (FR-007);
- `pnpm dev` without AWS (FR-026).

**Scale/Scope**:
- two new entities, two new course attributes;
- six core-table transitions, four notification types, four invariants;
- seven admin-api procedures; three new instructor-api procedures, and four changed (`view`, `publish`, `archive`, `restore`);
- eleven core-api read procedures for reviewers (two of them new);
- three admin portal screens, the instructor course editor, the student portal's reviewer mode;
- one backfill script.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design.*

| Principle | Result | Notes |
|-----------|--------|-------|
| I. AWS-native, serverless | Pass | DynamoDB and the existing Lambdas. Nothing new outside AWS |
| II. Generators first | Pass | No new project, Lambda or construct. Routers, entities, helpers, routes and a tooling script are code in existing projects. T001 confirms no generator applies (R-13) |
| III. Everything runs locally | Pass | Review is required in local dev too (`LOCAL_COURSE_REVIEW`). The local OIDC server already has an administrator, Carol, so the admin flow and reviewer mode run under `pnpm dev`. Notifications and email use the existing local pipeline |
| IV. Layered tests | Pass, planned | Unit tests for each transition, its conditions and races, the state function, the reviewer access helper (with a test that sorts every core-api procedure into reader or writer), the admin and instructor procedures and the portals. Four new invariants with breaking tests. A new e2e `course-review` scenario, an extended `phone-width`, and two concurrency tests. Every publishing e2e helper changes (R-9), and the task names the change. Impact check below |
| V. Single-table via ElectroDB | Pass | Two new entities in the core table. Access patterns A1 to A8, keys only, no new index. One scan, in tooling (A7). Stream features: search indexing and the course outline react to `course` changes as today. Neither needs a registration change, because a takedown is a change to `archived`, which search already handles, and outlines don't read status |
| VI. Secure by default | Pass | admin-api procedures are `adminProcedure`. Reviewer access in core-api is checked on the server from the token's groups, for read procedures only. An administrator can't review their own course (FR-011). No new public surface, no infra relaxation |
| VII. Change freely before launch | Pass | `course.view` outputs change outright and every caller is updated. Existing published courses get a `published` event from the backfill script; nothing reads "no event" as valid (R-10) |
| VIII. Repo conventions | Pass | `core-table/src/helpers/course-review.ts`, `helpers/invariants/course-review.ts`, `core-api/src/helpers/course-access.ts`, `admin-api/src/procedures/course.ts`; text-only buttons; e2e `screenshot()`s; docs in English; UI rules below |

Re-checked after Phase 1 design: unchanged.

### Impact check (constitution IV)

See [data-model.md](./data-model.md) "Impact check". In short:
- `course` gets a new writer path, through core-table, and two attributes. The existing curriculum and enrolment invariants keep their meaning, and each transition test asserts they still hold.
- `courseInstructor.courseUpdatedAt` stays covered by `instructor-course-updated-at`, because the refresh moves into core-table.
- `notification` gets four types, and the registry test is extended.
- `enrolment` and `order` are read only, through today's `status` checks.

## UI Rules

Rules from [packages/websites/CLAUDE.md](../../../packages/websites/CLAUDE.md) this feature touches, and what meets each:

| Area | Rule it touches | Shared component to use |
|------|-----------------|-------------------------|
| Admin course table | Rows hold an action link, so they stack below `sm`, with the name first and the other values labelled | the existing table pattern of `reviews-screen.tsx` |
| State picker | Lives in the address; a row of options scrolls inside itself | `routes/-search.ts` validation, `overflow-x-auto` |
| Feedback and reason dialogs | Typed work is guarded; Cancel and Escape share one handler; an error is shown in the dialog; the counter is tied with `aria-describedby`, not live | `useDiscardGuard`, `Dialog`, `ErrorAlert` |
| Approve, Restore, Submit, Withdraw | A running action is a `PendingButton`; the result is in a status region; focus goes back to the trigger or the page's heading | `PendingButton`, `StatusMessage`, `useReturnFocus` |
| Unavailable actions | Say why in visible text (an admin who teaches the course; Archive and Restore on a taken-down course) | plain text beside the control |
| Failed loads | Offer "Try again"; messages through `apiErrorMessage` | `ErrorAlert onRetry`, `apiErrorMessage` |
| Course detail and history | One `h1` outside the loading branch; the crumb is the course title | `usePageTitle`, `useBreadcrumbLabel` |
| Feedback text | User-written text is bounded and breaks long words | `break-words`, `whitespace-pre-line` |
| Reviewer banner, decision banner | Visible text, not only colour | `Alert` |
| New pages | Reachable from the nav | `app-layout.tsx` nav item "Courses" |

## Project Structure

### Documentation (this feature)

```text
specs/_archive/20261130-002921-admin-course-review/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── admin-api-course.md
│   ├── instructor-api-course-review.md
│   ├── core-api-reviewer-access.md
│   └── portals-ui.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/databases/core-table/src/
├── entities/course.ts                          # + submittedForReviewAt, takedown
├── entities/course-review-event.ts             # new
├── entities/course-review-queue-entry.ts       # new
├── helpers/course-review.ts                    # new: state, transitions, publishCourse(+Writes)
├── helpers/course-instructor.ts                # refreshInstructorCourseUpdatedAt, moved from instructor-api
├── helpers/notification-types.ts               # + four course_review.* types
└── helpers/invariants/course-review.ts         # new, + snapshot.ts
packages/common/infra-config/src/               # courseReview setting, env override
packages/common/server-utils/src/               # course-review-settings.ts, local-dev.ts
packages/infra/src/stacks/                      # course-review-settings.ts; instructor-api stack addSetting
packages/apis/instructor-api/src/               # course.ts, course-review.ts, curriculum guards, schema
packages/apis/admin-api/src/                    # procedures/course.ts, schema/course.ts, router
packages/apis/core-api/src/                     # helpers/course-access.ts; reviewer reads; listByInstructor reviewState
packages/websites/instructor-portal/src/        # course editor, badges, My Courses tabs
packages/websites/admin-portal/src/             # routes/courses/, home card, nav
packages/websites/student-portal/src/           # reviewer mode in learn/$courseId routes
packages/e2e/src/                               # helpers, scenarios/course-review.e2e.ts, concurrency/
packages/tooling/deploy/src/                    # backfill-course-review-events; my-learning-load
docs/src/content/docs/en/design/                # course-review.mdx (new), live-course-editing.mdx
```

**Structure Decision**: no new project. Every change lands in the package that owns that layer today.

## Complexity Tracking

No constitution violations.
