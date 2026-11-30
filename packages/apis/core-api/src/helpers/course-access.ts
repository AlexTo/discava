/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { type CourseReviewState, courseReviewState } from '@discava/core-table';
import { requireEnrolment } from '../procedures/enrolment.js';
import type { IEnrolment } from '../schema/index.js';

const ADMIN_GROUP = 'admin';

/** Who is reading a course's content: an enrolled student, or an administrator reviewing it. */
export type CourseViewer = 'learner' | 'reviewer';

/** A reviewer reads a course in every state but a draft that was never submitted. */
export const isReviewableState = (state: CourseReviewState) =>
  state !== 'draft';

/**
 * Who may read a course's content (contracts/core-api-reviewer-access.md).
 * An enrolled user (not dropped), an administrator included, is a
 * `'learner'`. An administrator who is not enrolled is a `'reviewer'` of a
 * course waiting for review, published, taken down or archived, and gets
 * NOT_FOUND for a draft. Anyone else is refused as `requireEnrolment`
 * refuses them.
 *
 * Only for reads: a write keeps `requireEnrolment`.
 */
export const requireLearnerOrReviewer = (
  course: {
    status: 'draft' | 'published' | 'archived';
    submittedForReviewAt?: string;
    takedown?: unknown;
  },
  enrolment: IEnrolment | null,
  user: { groups: string[] },
): CourseViewer => {
  if (enrolment && enrolment.status !== 'dropped') {
    return 'learner';
  }
  if (
    user.groups.includes(ADMIN_GROUP) &&
    isReviewableState(courseReviewState(course as never))
  ) {
    return 'reviewer';
  }
  // Neither enrolled nor a reviewer: refused as for any user who is not
  // enrolled (this always throws).
  requireEnrolment(course, enrolment);
  return 'learner';
};
