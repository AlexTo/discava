/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { transactionConflict } from '@discava/common-server-utils/trpc-api-base';
import {
  submitCourseForReview as submitCourseForReviewInTable,
  VersionConflictError,
  withdrawCourseFromReview as withdrawCourseFromReviewInTable,
} from '@discava/core-table';
import { TRPCError } from '@trpc/server';
import { getCourseOrThrow } from '../helpers/course-access.js';
import { instructorReviewActor } from '../helpers/course-review-actor.js';
import { loadCourseView } from '../helpers/course-view.js';
import { courseInstructorProcedure } from '../init.js';
import {
  CourseReviewHistoryInputSchema,
  CourseReviewHistoryOutputSchema,
  SubmitCourseForReviewInputSchema,
  SubmitCourseForReviewOutputSchema,
  WithdrawCourseFromReviewInputSchema,
  WithdrawCourseFromReviewOutputSchema,
} from '../schema/index.js';

// Losing the course's version to concurrent writers changed nothing: CONFLICT.
const conflictOnVersion = (error: unknown): never => {
  throw error instanceof VersionConflictError ? transactionConflict() : error;
};

// An instructor sends a draft, or a taken-down course, to the administrators.
// The rule and its transaction are core-table's `submitCourseForReview`; this
// maps its outcomes. Any instructor of the course may submit it.
export const submitCourseForReview = courseInstructorProcedure(
  SubmitCourseForReviewInputSchema,
)
  .output(SubmitCourseForReviewOutputSchema)
  .mutation(async ({ ctx, input }) => {
    const { coreTable } = ctx;
    const { courseId } = input;

    const result = await submitCourseForReviewInTable({
      coreTable,
      courseId,
      actor: await instructorReviewActor(coreTable, ctx.user),
    }).catch(conflictOnVersion);
    switch (result.outcome) {
      case 'ok':
        return loadCourseView(coreTable, courseId);
      case 'not_found':
        throw new TRPCError({ code: 'NOT_FOUND' });
      case 'no_visible_content':
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message:
            'Add at least one visible content item before submitting the course for review',
        });
      case 'content_changed':
        throw new TRPCError({
          code: 'CONFLICT',
          message:
            "The course's content changed while submitting it; please retry",
        });
      case 'wrong_state':
        throw await wrongState(coreTable, courseId);
      default:
        // `already_decided`: another request moved the course first.
        throw new TRPCError({
          code: 'CONFLICT',
          message: 'The course was modified by another request; please retry',
        });
    }
  });

// An instructor takes a waiting course back, to draft or to taken down.
export const withdrawCourseFromReview = courseInstructorProcedure(
  WithdrawCourseFromReviewInputSchema,
)
  .output(WithdrawCourseFromReviewOutputSchema)
  .mutation(async ({ ctx, input }) => {
    const { coreTable } = ctx;
    const { courseId } = input;

    const result = await withdrawCourseFromReviewInTable({
      coreTable,
      courseId,
      actor: await instructorReviewActor(coreTable, ctx.user),
    }).catch(conflictOnVersion);
    switch (result.outcome) {
      case 'ok':
        return loadCourseView(coreTable, courseId);
      case 'not_found':
        throw new TRPCError({ code: 'NOT_FOUND' });
      default:
        // `wrong_state`, or `already_decided`: an administrator's decision
        // reached the course first.
        throw new TRPCError({
          code: 'CONFLICT',
          message: 'The course is no longer waiting for review',
        });
    }
  });

// Decisions, feedback and reasons on the instructor's own course, newest
// first, with the names of whoever made them.
export const courseReviewHistory = courseInstructorProcedure(
  CourseReviewHistoryInputSchema,
)
  .output(CourseReviewHistoryOutputSchema)
  .query(async ({ ctx, input }) => {
    const { data: events } =
      await ctx.coreTable.entities.courseReviewEvent.query
        .primary({ courseId: input.courseId })
        .go({ pages: 'all', order: 'desc' });
    return {
      history: events.map((event) => ({
        eventId: event.eventId,
        type: event.type,
        occurredAt: event.occurredAt,
        actorName: event.actorName,
        actorRole: event.actorRole,
        ...(event.message !== undefined && { message: event.message }),
      })),
    };
  });

// Why a course that isn't a draft or taken down can't be submitted.
const wrongState = async (
  coreTable: Parameters<typeof getCourseOrThrow>[0],
  courseId: string,
) => {
  const course = await getCourseOrThrow(coreTable, courseId);
  if (course.submittedForReviewAt) {
    return new TRPCError({
      code: 'CONFLICT',
      message: 'The course is already waiting for review',
    });
  }
  return new TRPCError({
    code: 'PRECONDITION_FAILED',
    message:
      course.status === 'archived'
        ? 'Restore the course before submitting it'
        : 'Only a draft course can be submitted for review',
  });
};
