/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { entityId } from '@discava/common-server-utils/entity-id';
import { COURSE_REVIEW_MESSAGE_MAX } from '@discava/core-table';
import { z } from 'zod';

// The admin course review screens (specs/_archive/20261130-002921-admin-course-review/
// contracts/admin-api-course.md).

export const CourseReviewStateSchema = z.enum([
  'draft',
  'in_review',
  'published',
  'taken_down',
  'archived',
]);

export const CourseReviewEventSchema = z.object({
  eventId: z.string(),
  type: z.enum([
    'submitted',
    'withdrawn',
    'approved',
    'changes_requested',
    'taken_down',
    'restored',
    'published',
  ]),
  occurredAt: z.string(),
  actorName: z.string(),
  actorRole: z.enum(['instructor', 'admin', 'system']),
  message: z.string().optional(),
});

export const AdminCourseSummarySchema = z.object({
  courseId: entityId().max(128),
  title: z.string(),
  state: CourseReviewStateSchema,
  // True for taken_down, and for in_review after a takedown.
  takenDown: z.boolean(),
  instructorNames: z.array(z.string()),
  // Minor units; 0 is free.
  priceAmount: z.number().int(),
  currency: z.string().optional(),
  // in_review only.
  submittedAt: z.string().optional(),
  // The latest change to the course or its curriculum.
  updatedAt: z.string(),
  // in_review only: the course or its curriculum changed after submission.
  changedAfterSubmission: z.boolean().optional(),
});

export const ListAdminCoursesInputSchema = z.object({
  state: CourseReviewStateSchema,
  // Only courses whose title contains this text, ignoring case.
  title: z.string().trim().min(1).max(200).optional(),
  cursor: z.string().min(1).optional(),
  limit: z.number().int().min(1).max(50).default(20),
});

export const ListAdminCoursesOutputSchema = z.object({
  items: z.array(AdminCourseSummarySchema),
  cursor: z.string().nullable(),
});

export const CourseQueueSummaryOutputSchema = z.object({
  waiting: z.number().int().min(0),
  oldestSubmittedAt: z.string().nullable(),
});

export const CourseIdInputSchema = z.object({
  courseId: entityId().uuid(),
});

// Feedback or a reason, in plain text.
export const MessageSchema = z
  .string()
  .trim()
  .min(1)
  .max(COURSE_REVIEW_MESSAGE_MAX);

// `reviewedUpTo` is the course's `updatedAt` as the administrator last read it;
// approval is refused when the course changed after that.
export const ApproveCourseInputSchema = CourseIdInputSchema.extend({
  reviewedUpTo: z.string().datetime(),
});

export const RequestCourseChangesInputSchema = CourseIdInputSchema.extend({
  feedback: MessageSchema,
});

export const TakeDownCourseInputSchema = CourseIdInputSchema.extend({
  reason: MessageSchema,
});

export const GetAdminCourseOutputSchema = AdminCourseSummarySchema.extend({
  description: z.string(),
  // Effectively visible only, as learners see.
  moduleCount: z.number().int(),
  lessonCount: z.number().int(),
  itemCount: z.number().int(),
  takedown: z
    .object({ at: z.string(), byName: z.string(), reason: z.string() })
    .optional(),
  // Newest first, complete.
  history: z.array(CourseReviewEventSchema),
  // The course has been published at some point, which a take-down needs.
  wasPublished: z.boolean(),
  // The caller is an instructor of the course.
  teachesCourse: z.boolean(),
});

export type IAdminCourseSummary = z.output<typeof AdminCourseSummarySchema>;
export type IGetAdminCourseOutput = z.output<typeof GetAdminCourseOutputSchema>;
