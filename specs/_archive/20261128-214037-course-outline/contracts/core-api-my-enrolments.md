# Contract: `course.myEnrolments` (core-api)

`packages/apis/core-api/src/procedures/my-enrolments.ts`, with schemas in `src/schema/enrolment.ts`. It is a query, signed-in students only (`courseProcedure`), and returns only the caller's own enrolments, as today.

## Input

```ts
MyEnrolmentsInputSchema = z.object({
  status: z.enum(['active', 'completed']),
  cursor: z.string().min(1).optional(),
  limit: z.number().int().min(1).max(24).default(12),
});
```

- `status` picks the tab: `active` is an enrolment with status `active`, and `completed` is one with status `completed`. Dropped enrolments are never returned.
- `cursor` is the `nextCursor` of the previous page, opaque to the client.
- A malformed `cursor` (not base64url JSON `{ r: string, c: string }`) is `BAD_REQUEST` with "Invalid cursor".

The input was optional and empty before. It now requires `status`, an outright change (constitution VII). Every caller is updated in the same pull request (`signed-in-home.tsx`, `my-learning/index.tsx`, and the e2e scenarios `router.e2e.ts` and `router-failure.e2e.ts`).

## Output

```ts
MyEnrolmentsOutputSchema = z.object({
  items: z.array(MyEnrolmentSchema),          // unchanged item shape
  nextCursor: z.string().nullable(),          // null on the last page
  counts: z.object({ active: z.number().int(), completed: z.number().int() }),
  enrolledCourseIds: z.array(z.string()),     // every enrolment that isn't dropped
});
```

- **`items`**: the enrolments of `status` that aren't dropped and whose course exists and isn't a draft. They are ordered by recency (`lastActivityAt`, else `createdAt`, newest first), then by `courseId` ascending, and start after the cursor's position. There are at most `limit`.
  - A course that is missing or a draft is skipped and doesn't count against `limit`. The procedure reads further enrolments to fill the page, in batches of `limit`.
- **Item fields**: unchanged from `MyEnrolmentSchema`. `nextLesson` and `newItemCount` come from the outline (data-model.md). When the course's outline is missing, `nextLesson` is `null` and `newItemCount` is `0`.
- **`nextCursor`**: the position of the last item returned, or `null` when no enrolment of `status` remains after it.
- **`counts`**: the number of enrolments, dropped excluded, per status, over all of the caller's enrolments. Courses that turn out to be missing or drafts when a page is built still count (see the note below).
- **`enrolledCourseIds`**: the `courseId` of every enrolment that isn't dropped.

Note on counts:
- A draft or missing course can't have an active enrolment in practice: a course can't be unpublished or deleted with students in it, and `enrolment-in-published-course` checks that.
- So `counts` is computed from the enrolment records alone, with no course reads (FR-003), and `items` skips such a course defensively, as today.

## Reads (bounded; research R-6)

1. A1, once.
2. A2 and A3 in parallel for the page's course IDs.
3. A4 for each page course, and A5 for each page course whose outline has a completed lesson, all in parallel.

No `module`, `lesson` or `contentItem` record is read. The unit test `my-enrolments.test.ts` asserts:
- the number and kind of reads for 12 and for 150 enrolments, the same apart from A1's pages;
- that no curriculum entity is queried.

## Errors

| Case | Result |
|------|--------|
| Not signed in | `UNAUTHORIZED` (unchanged) |
| Malformed cursor | `BAD_REQUEST` "Invalid cursor" |
| `limit` out of range | `BAD_REQUEST` (zod) |
| A table read fails | the error propagates as today (`INTERNAL_SERVER_ERROR`) |
