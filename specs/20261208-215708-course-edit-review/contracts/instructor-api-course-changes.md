# Contract: instructor-api, changes to a published course

`packages/apis/instructor-api`. Review transitions go through `core-table/src/helpers/course-review.ts`, landing writes through `core-table/src/helpers/course-landing-change.ts`, publishing through `curriculum-publish.ts`, and replacements through `media-hold.ts` (research R-13). "Gated" is `isGatedWrite` (research R-1): review required, and the course `published` or taken down.

## Gated writes (changed behaviour, same inputs)

| Procedure | Not gated (as today) | Gated |
|---|---|---|
| `course.update` (title, description) | patches the course | writes `pendingLanding.title` / `description` (`null` for a removed description). A value equal to the live one removes that field from `pendingLanding` instead |
| `course.updateLanding` (learning outcomes, requirements) | `courseLandingWrites` | writes `pendingLanding.learningOutcomes` / `requirements`, normalised as today, with the same equal-to-live rule |
| `course.updateImage` | sets `imageKey`, detaches the previous object | writes `pendingLanding.imageKey` (`null` for a removal). The live object is kept. A pending image replaced again is detached |
| `coursePreview.create`, `coursePreview.replace` | as today | always set `awaitingReviewSince`. `replace` keeps the approved `previousS3Key` and `previousDurationSeconds` when the preview was `ready` (research R-2) |
| `module.publish`, `lesson.publish`, `contentItem.publish` | sets `visibility: 'visible'` and `publishedAt` on the record and its never-published descendants; a record that already has `awaitingReviewSince` keeps it and gets no `publishedAt` | sets `visibility: 'visible'` and `awaitingReviewSince` instead of `publishedAt` on those same records. A record that has a `publishedAt` (learners had it) is published as today |
| `contentItem.updateVideo` (replacement) | as today | sets `replacementAwaitingReviewSince` when the item has a `publishedAt` and no `awaitingReviewSince`, whatever its `status`. A `ready` item's `s3Key` and `durationSeconds` become `previousS3Key` and `previousDurationSeconds`; a `pending` or `failed` one is held with no approved version. Replacing again keeps the approved version and retires the unapproved upload |
| `contentItem.updateFile` (replacement) | as today | sets `replacementAwaitingReviewSince` on an approved item (as for video), and `previousFile` (the approved file) on the first replacement when there is one. Replacing again keeps `previousFile` and schedules cleanup of the unapproved upload. Cleanup of the approved file waits for the decision |

Outputs are unchanged, except that `course.view` (below) shows the waiting state.

## `course.view` (query, changed output)

Adds:

```ts
pendingLanding?: { since: string, title?: string, description?: string, imageUrl?: string,
                   learningOutcomes?: string[], requirements?: string[] },
preview?: { ...as today, awaitingReviewSince?: string },
changeReview: {
  state: 'none' | 'unsubmitted' | 'in_review' | 'sent_back',
  waitingCount: number,          // the change set's size (data-model "Derived state")
  limit: number,                 // changeSetLimit for this course
  submittedAt?: string,
  feedback?: { message: string, byName: string, at: string },   // sent_back only
},
```

Each module, lesson and content item adds `awaitingReviewSince?`. Each video and file item adds `replacementAwaitingReviewSince?`.

## `course.submitChanges` (mutation, new)

```ts
input:  { courseId }
output: the course, as course.view
```

- From `unsubmitted` or `sent_back`, on a `published` course, whatever the review setting (research R-11).
- `PRECONDITION_FAILED` "There are no changes waiting for review" when the change set is empty.
- `PRECONDITION_FAILED` "This submission has <n> changes; at most <limit> can be approved together. Hide some new content and submit it later" over the limit (spec FR-016).
- `CONFLICT` "The changes are already waiting for review" from `in_review`.
- `PRECONDITION_FAILED` "An administrator took this course down. Submit it for review to bring it back" on a taken-down course: its changes are reviewed with the course (`course.submitForReview`).

## `course.withdrawChanges` (mutation, new)

```ts
input:  { courseId }
output: the course, as course.view
```

From `in_review`. `CONFLICT` "The changes are no longer waiting for review" otherwise.

## Undo (mutations, new)

| Procedure | Input | Effect | Errors |
|---|---|---|---|
| `course.undoLandingChange` | `{ courseId, fields: ('title' \| 'description' \| 'image' \| 'learningOutcomes' \| 'requirements')[] }` (non-empty) | removes those fields from `pendingLanding`, and the map with its last field; detaches a pending image | none when nothing was pending (a repeat writes nothing) |
| `contentItem.undoReplacement` | `{ courseId, moduleId, lessonId, contentItemId }` | puts the approved version back as current (`s3Key` ← `previousS3Key`, `status: 'ready'`, or the file and its `submissionNonce` from `previousFile`), removes the flag, retires the unapproved version. A replacement still processing is abandoned: `submissionNonce`, `mediaConvertJobId` and the transcode-pending attributes are removed, conditioned on the nonce read, so its late completion does nothing | `PRECONDITION_FAILED` "Restore the course (module, lesson) first" under an archived record, as other edits; nothing written when nothing is held |
| `coursePreview.undoReplacement` | `{ courseId }` | as above for the preview. A held new preview with no approved version is removed | as above |

Permanent delete of a content item with a held replacement removes both versions' objects.

Undoing while the changes are `in_review` is allowed. The administrator's approval is then refused by the #1733 check, since the course changed after they opened it.

## `course.reviewHistory` (query, changed output)

Includes the four `changes_*` event types.

## `course.archive` (mutation, changed)

`CONFLICT` "Withdraw the changes from review before archiving the course" while `changesSubmittedAt` is set, with `notExists(changesSubmittedAt)` in its condition (spec FR-022).
