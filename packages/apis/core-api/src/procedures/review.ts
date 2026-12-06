/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { withCursor } from '@discava/common-server-utils/cursor';
import { transactionConflict } from '@discava/common-server-utils/trpc-api-base';
import {
  type CoreTable,
  cancellationReasons,
  classifyReviewCancellation,
  courseReviewState,
  hasTransactionConflict,
  type ReviewWrite,
  reviewerName,
  reviewNotifications,
  reviewWrites,
} from '@discava/core-table';
import { TRPCError } from '@trpc/server';
import { isReviewableState } from '../helpers/course-access.js';
import { ratingFigures } from '../helpers/rating.js';
import { courseProcedure, publicCourseProcedure } from '../init.js';
import {
  DeleteReviewInputSchema,
  DeleteReviewOutputSchema,
  EditReviewInputSchema,
  type IOwnReview,
  type IPublicReview,
  MyReviewInputSchema,
  MyReviewOutputSchema,
  OwnReviewSchema,
  PostReviewInputSchema,
  ReviewListInputSchema,
  ReviewListOutputSchema,
  ReviewSummaryInputSchema,
  ReviewSummaryOutputSchema,
} from '../schema/index.js';

type StoredReview = NonNullable<
  Awaited<
    ReturnType<ReturnType<CoreTable['entities']['review']['get']>['go']>
  >['data']
>;

const REMOVED_MESSAGE = 'This review was removed';
const OWN_COURSE_MESSAGE = 'You cannot review a course you teach';
const STALE_MESSAGE = 'Your review changed; reload it';

const responseOf = (review: StoredReview) =>
  review.responseText === undefined
    ? undefined
    : {
        text: review.responseText,
        byName: review.responseByName ?? '',
        at: review.responseAt ?? '',
      };

// A review as its author sees it. Built key by key, so nothing else on the
// record (the userId, who removed it) can reach the caller.
const toOwnReview = (review: StoredReview): IOwnReview => ({
  rating: review.rating,
  text: review.text,
  createdAt: review.createdAt,
  editedAt: review.editedAt,
  version: review.version,
  status: review.status,
  removedReason: review.status === 'removed' ? review.removedReason : undefined,
  response: responseOf(review),
});

// A review as anyone sees it: no userId, version, status or removal field.
const toPublicReview = (review: StoredReview): IPublicReview => ({
  reviewerName: review.reviewerName,
  rating: review.rating,
  text: review.text,
  createdAt: review.createdAt,
  editedAt: review.editedAt,
  response: responseOf(review),
});

const getReview = async (
  coreTable: CoreTable,
  courseId: string,
  userId: string,
) => (await coreTable.entities.review.get({ courseId, userId }).go()).data;

// The review an edit or delete is about: the caller's own, still visible.
const requireOwnVisibleReview = async (
  coreTable: CoreTable,
  courseId: string,
  userId: string,
) => {
  const review = await getReview(coreTable, courseId, userId);
  if (!review) {
    throw new TRPCError({ code: 'NOT_FOUND' });
  }
  if (review.status === 'removed') {
    throw new TRPCError({ code: 'FORBIDDEN', message: REMOVED_MESSAGE });
  }
  return review;
};

// Runs the write; on a cancellation, works out why and throws. `onCancelled`
// runs once a condition failed, to say what changed. `onConflict`, when
// given, takes the place of the CONFLICT a TransactionConflict answers.
const commit = async (
  coreTable: CoreTable,
  write: ReviewWrite,
  onCancelled: (
    cancellation: ReturnType<typeof classifyReviewCancellation>,
  ) => Promise<void>,
  onConflict?: () => Promise<void>,
) => {
  const { canceled, data } = await coreTable.transaction
    .write((entities) => reviewWrites(entities, write))
    .go();
  if (!canceled) {
    return;
  }
  const reasons = cancellationReasons(data);
  if (hasTransactionConflict(reasons)) {
    return onConflict ? onConflict() : Promise.reject(transactionConflict());
  }
  return onCancelled(classifyReviewCancellation(write.action, reasons));
};

// An edit or delete whose conditions failed: the review changed since it was
// read, or was removed or deleted meanwhile.
const staleReview = async (
  coreTable: CoreTable,
  courseId: string,
  userId: string,
  cancellation: ReturnType<typeof classifyReviewCancellation>,
): Promise<never> => {
  if (cancellation === undefined) {
    throw new TRPCError({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Failed to change the review',
    });
  }
  if (cancellation === 'own-course') {
    throw new TRPCError({ code: 'FORBIDDEN', message: OWN_COURSE_MESSAGE });
  }
  await requireOwnVisibleReview(coreTable, courseId, userId);
  throw new TRPCError({ code: 'CONFLICT', message: STALE_MESSAGE });
};

const requireWritten = async (
  coreTable: CoreTable,
  courseId: string,
  userId: string,
) => {
  // Transactions don't return the written attributes.
  const review = await getReview(coreTable, courseId, userId);
  if (!review) {
    throw new TRPCError({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'The review was not found after it was written',
    });
  }
  return toOwnReview(review);
};

// The caller's review of a course, or null. A removed one comes back with its
// status and reason so the portal can show the notice and hide the form.
export const myReview = courseProcedure
  .input(MyReviewInputSchema)
  .output(MyReviewOutputSchema)
  .query(async ({ ctx, input }) => {
    const review = await getReview(ctx.coreTable, input.courseId, ctx.user.sub);
    return review ? toOwnReview(review) : null;
  });

// Posts the caller's review. Enrolment, the course's status and the one review
// per student are all checked in the transaction that writes it.
export const postReview = courseProcedure
  .input(PostReviewInputSchema)
  .output(OwnReviewSchema)
  .mutation(async ({ ctx, input }) => {
    const coreTable = ctx.coreTable;
    const { courseId, rating, text } = input;
    const userId = ctx.user.sub;

    const { data: user } = await coreTable.entities.user.get({ userId }).go();
    const at = new Date().toISOString();
    const post = {
      action: 'post' as const,
      courseId,
      userId,
      at,
      reviewerName: reviewerName(user),
      rating,
      text,
    };

    // The instructors are told in the same transaction as the post. Anything
    // the transaction cancels over that the review itself doesn't explain (an
    // instructor's unread count changed or was held by another transaction,
    // or the same student's earlier review was deleted and posted again
    // by a request that read the enrolment before it was marked) is retried without the
    // notifications: the review matters more than the notice.
    // A student who deleted a review and posts again has told them already.
    const { data: enrolment } = await coreTable.entities.enrolment
      .get({ courseId, userId })
      .go();
    const notifications = enrolment?.reviewNotified
      ? []
      : await instructorNotifications(coreTable, post);
    const withoutNotifications = () =>
      commit(coreTable, post, (retried) =>
        postCancelled(coreTable, courseId, userId, retried),
      );

    await commit(
      coreTable,
      { ...post, notifications },
      async (cancellation) => {
        if (cancellation === undefined && notifications.length > 0) {
          return withoutNotifications();
        }
        return postCancelled(coreTable, courseId, userId, cancellation);
      },
      notifications.length > 0 ? withoutNotifications : undefined,
    );

    return requireWritten(coreTable, courseId, userId);
  });

const instructorNotifications = async (
  coreTable: CoreTable,
  post: { courseId: string; userId: string; at: string; rating: number },
) => {
  const { courseId } = post;
  const [{ data: course }, { data: memberships }] = await Promise.all([
    coreTable.entities.course.get({ courseId }).go(),
    coreTable.entities.courseInstructor.query.primary({ courseId }).go(),
  ]);
  if (!course || memberships.length === 0) {
    return [];
  }
  return reviewNotifications(coreTable, {
    courseId,
    courseTitle: course.title,
    studentId: post.userId,
    rating: post.rating,
    createdAt: post.at,
    instructorIds: memberships.map(({ instructorId }) => instructorId),
  });
};

const postCancelled = async (
  coreTable: CoreTable,
  courseId: string,
  userId: string,
  cancellation: ReturnType<typeof classifyReviewCancellation>,
): Promise<never> => {
  if (cancellation === 'already-reviewed') {
    const existing = await getReview(coreTable, courseId, userId);
    throw new TRPCError({
      code: 'CONFLICT',
      message:
        existing?.status === 'removed'
          ? 'Your review of this course was removed'
          : 'You already reviewed this course',
    });
  }
  if (cancellation === 'own-course') {
    throw new TRPCError({ code: 'FORBIDDEN', message: OWN_COURSE_MESSAGE });
  }
  if (cancellation === 'not-enrolled') {
    throw new TRPCError({
      code: 'FORBIDDEN',
      message: 'Enrol in the course to review it',
    });
  }
  if (cancellation === 'course-closed') {
    throw new TRPCError({
      code: 'PRECONDITION_FAILED',
      message: 'This course is not open for new reviews',
    });
  }
  throw new TRPCError({
    code: 'INTERNAL_SERVER_ERROR',
    message: 'Failed to post the review',
  });
};

// Changes the caller's review, whatever the course's or enrolment's status.
export const editReview = courseProcedure
  .input(EditReviewInputSchema)
  .output(OwnReviewSchema)
  .mutation(async ({ ctx, input }) => {
    const coreTable = ctx.coreTable;
    const { courseId, rating, text, version } = input;
    const userId = ctx.user.sub;

    const review = await requireOwnVisibleReview(coreTable, courseId, userId);
    if (review.version !== version) {
      throw new TRPCError({ code: 'CONFLICT', message: STALE_MESSAGE });
    }

    await commit(
      coreTable,
      {
        action: 'edit',
        courseId,
        userId,
        at: new Date().toISOString(),
        rating,
        text,
        existing: { version, rating: review.rating },
      },
      (cancellation) => staleReview(coreTable, courseId, userId, cancellation),
    );

    return requireWritten(coreTable, courseId, userId);
  });

export const deleteReview = courseProcedure
  .input(DeleteReviewInputSchema)
  .output(DeleteReviewOutputSchema)
  .mutation(async ({ ctx, input }) => {
    const coreTable = ctx.coreTable;
    const { courseId, version } = input;
    const userId = ctx.user.sub;

    const review = await requireOwnVisibleReview(coreTable, courseId, userId);
    if (review.version !== version) {
      throw new TRPCError({ code: 'CONFLICT', message: STALE_MESSAGE });
    }

    await commit(
      coreTable,
      {
        action: 'delete',
        courseId,
        userId,
        at: new Date().toISOString(),
        existing: { version, rating: review.rating },
      },
      (cancellation) => staleReview(coreTable, courseId, userId, cancellation),
    );

    return { deleted: true as const };
  });

// Both are public (no authorizer, so no caller identity): they serve the
// reviews of a published course only. Any other course answers as one that
// doesn't exist, so an archived or taken-down course's existence and reviews
// aren't leaked, as course.publicView does. Not tied to enrolment: the learner
// view shows no reviews for a course that isn't published either. An
// administrator reviewing the course reads them through reviewLandingSummary
// and reviewLandingList, and a course's instructors through instructor-api.
const isPublished = async (coreTable: CoreTable, courseId: string) => {
  const { data: course } = await coreTable.entities.course
    .get({ courseId })
    .go();
  return course?.status === 'published';
};

// For an administrator reviewing the course: any reviewable state. Anyone
// else, and a draft, is NOT_FOUND, as in course.reviewLanding.
const requireReviewer = async (
  coreTable: CoreTable,
  user: { groups: string[] },
  courseId: string,
) => {
  const { data: course } = await coreTable.entities.course
    .get({ courseId })
    .go();
  if (
    !user.groups.includes('admin') ||
    !course ||
    !isReviewableState(courseReviewState(course))
  ) {
    throw new TRPCError({ code: 'NOT_FOUND' });
  }
};

const readSummary = async (coreTable: CoreTable, courseId: string) => {
  const { data } = await coreTable.entities.courseRating.get({ courseId }).go();
  const { count, average, stars } = ratingFigures(data);
  return {
    count,
    average,
    stars: {
      1: stars[0],
      2: stars[1],
      3: stars[2],
      4: stars[3],
      5: stars[4],
    },
  };
};

// Visible reviews, newest first. Removed reviews stay in the index, so a page
// is filled by reading on until `limit` are kept or it ends.
const readReviews = async (
  coreTable: CoreTable,
  {
    courseId,
    limit,
    cursor: from,
  }: { courseId: string; limit: number; cursor?: string },
) => {
  const items: IPublicReview[] = [];
  let cursor: string | null = from ?? null;
  do {
    const page = await withCursor(from, () =>
      coreTable.entities.review.query.byCourse({ courseId }).go({
        cursor: cursor ?? undefined,
        limit: limit - items.length,
        order: 'desc',
      }),
    );
    for (const stored of page.data) {
      if (stored.status === 'visible') {
        items.push(toPublicReview(stored));
      }
    }
    cursor = page.cursor;
  } while (items.length < limit && cursor !== null);

  return { items, cursor };
};

const NO_SUMMARY = {
  count: 0,
  stars: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
};

// A course's rating summary: one keyed get of its tally.
export const reviewSummary = publicCourseProcedure
  .input(ReviewSummaryInputSchema)
  .output(ReviewSummaryOutputSchema)
  .query(async ({ ctx, input }) =>
    (await isPublished(ctx.coreTable, input.courseId))
      ? readSummary(ctx.coreTable, input.courseId)
      : NO_SUMMARY,
  );

// A course's visible reviews, newest first.
export const listReviews = publicCourseProcedure
  .input(ReviewListInputSchema)
  .output(ReviewListOutputSchema)
  .query(async ({ ctx, input }) =>
    (await isPublished(ctx.coreTable, input.courseId))
      ? readReviews(ctx.coreTable, input)
      : { items: [], cursor: null },
  );

// reviewSummary for an administrator reviewing the course (the reviewer's
// landing page), who reads those of a course that isn't published.
export const reviewLandingSummary = courseProcedure
  .input(ReviewSummaryInputSchema)
  .output(ReviewSummaryOutputSchema)
  .query(async ({ ctx, input }) => {
    await requireReviewer(ctx.coreTable, ctx.user, input.courseId);
    return readSummary(ctx.coreTable, input.courseId);
  });

// listReviews for an administrator reviewing the course.
export const reviewLandingList = courseProcedure
  .input(ReviewListInputSchema)
  .output(ReviewListOutputSchema)
  .query(async ({ ctx, input }) => {
    await requireReviewer(ctx.coreTable, ctx.user, input.courseId);
    return readReviews(ctx.coreTable, input);
  });
