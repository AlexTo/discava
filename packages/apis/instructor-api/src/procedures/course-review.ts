/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { submitCourseForReview as submitCourseForReviewInTable } from '@discava/core-table';
import { TRPCError } from '@trpc/server';
import { getCourseOrThrow } from '../helpers/course-access.js';
import { instructorReviewActor } from '../helpers/course-review-actor.js';
import { loadCourseView } from '../helpers/course-view.js';
import { courseInstructorProcedure } from '../init.js';
import {
  SubmitCourseForReviewInputSchema,
  SubmitCourseForReviewOutputSchema,
} from '../schema/index.js';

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
    });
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
