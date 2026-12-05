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
    // or the same student's earlier review was deleted and posted again,
    // which names the same notification) is retried without the
    // notifications: the review matters more than the notice.
    const notifications = await instructorNotifications(coreTable, post);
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

// Whether the caller may read a course's reviews: the same rule as
// course.publicView and course.reviewLandingCourse. Anyone reads a published
// course's; only an administrator reads those of a course in another
// reviewable state (waiting for review, taken down, archived). Anyone else
// gets what a course that doesn't exist gets, so an archived or taken-down
// course's existence and reviews aren't leaked. Not tied to enrolment: the
// learner view shows no reviews for a course that isn't published either.
const mayReadReviews = async (
  coreTable: CoreTable,
  user: { groups: string[] } | undefined,
  courseId: string,
) => {
  const { data: course } = await coreTable.entities.course
    .get({ courseId })
    .go();
  if (!course) {
    return false;
  }
  if (course.status === 'published') {
    return true;
  }
  return (
    user?.groups.includes('admin') === true &&
    isReviewableState(courseReviewState(course))
  );
};

// A course's rating summary: one keyed get of its tally.
export const reviewSummary = publicCourseProcedure
  .input(ReviewSummaryInputSchema)
  .output(ReviewSummaryOutputSchema)
  .query(async ({ ctx, input }) => {
    const visible = await mayReadReviews(
      ctx.coreTable,
      ctx.user,
      input.courseId,
    );
    const { data } = visible
      ? await ctx.coreTable.entities.courseRating
          .get({ courseId: input.courseId })
          .go()
      : { data: null };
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
  });

// A course's visible reviews, newest first. Removed reviews stay in the index,
// so a page is filled by reading on until `limit` are kept or it ends.
export const listReviews = publicCourseProcedure
  .input(ReviewListInputSchema)
  .output(ReviewListOutputSchema)
  .query(async ({ ctx, input }) => {
    const { review } = ctx.coreTable.entities;
    const { courseId, limit } = input;

    if (!(await mayReadReviews(ctx.coreTable, ctx.user, courseId))) {
      return { items: [], cursor: null };
    }

    const items: IPublicReview[] = [];
    let cursor: string | null = input.cursor ?? null;
    do {
      const page = await withCursor(input.cursor, () =>
        review.query.byCourse({ courseId }).go({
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
  });
