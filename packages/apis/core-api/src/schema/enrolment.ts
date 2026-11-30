/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { entityId } from '@discava/common-server-utils/entity-id';
import { z } from 'zod';

export const EnrolmentSchema = z.object({
  courseId: entityId().max(128),
  userId: z.string().max(128),
  status: z.enum(['active', 'completed', 'dropped']),
  progressPercent: z.number(),
  // When the student completed the course; set with status 'completed'.
  completedAt: z.string().optional(),
  // When the student last completed an item or submitted a quiz attempt.
  lastActivityAt: z.string().optional(),
  // What the student did with the first-lesson prompt; absent while it is open.
  firstLessonPromptState: z.enum(['answered', 'dismissed']).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type IEnrolment = z.output<typeof EnrolmentSchema>;

export const EnrolInputSchema = z.object({
  courseId: entityId().max(128),
});

export type IEnrolInput = z.output<typeof EnrolInputSchema>;

export const EnrolOutputSchema = EnrolmentSchema;

export const DismissFirstLessonPromptInputSchema = z.object({
  courseId: entityId().max(128),
});

export const DismissFirstLessonPromptOutputSchema = EnrolmentSchema;

export const MyEnrolmentInputSchema = z.object({
  courseId: entityId().max(128),
});

export type IMyEnrolmentInput = z.output<typeof MyEnrolmentInputSchema>;

// The enrolment as the student sees it: `paidFor` says whether it came from a
// purchase (it names an order), without exposing the order.
export const MyCourseEnrolmentSchema = EnrolmentSchema.extend({
  paidFor: z.boolean(),
  // An earlier order of theirs for this course was refunded at their own
  // request, so a new purchase can't be refunded the same way.
  refundedBefore: z.boolean(),
});

// null when the caller isn't enrolled in the course.
export const MyEnrolmentOutputSchema = MyCourseEnrolmentSchema.nullable();

export const UnenrolInputSchema = z.object({
  courseId: entityId().max(128),
});

export const UnenrolOutputSchema = MyCourseEnrolmentSchema;

// Which tab a page is for: an enrolment still being worked on, or a finished
// one. Dropped enrolments are never listed.
export const MyEnrolmentsInputSchema = z.object({
  status: z.enum(['active', 'completed']),
  // The `nextCursor` of the previous page; opaque to the client.
  cursor: z.string().min(1).optional(),
  limit: z.number().int().min(1).max(24).default(12),
});

export type IMyEnrolmentsInput = z.output<typeof MyEnrolmentsInputSchema>;

// Where a student picks a course up: the first lesson, in course order, that
// they haven't completed.
export const NextLessonSchema = z.object({
  lessonId: entityId().max(128),
  title: z.string(),
  moduleTitle: z.string(),
  // 0-based position of its module in the course.
  moduleIndex: z.number(),
});

export const MyEnrolmentSchema = z.object({
  courseId: entityId().max(128),
  title: z.string(),
  description: z.string().optional(),
  imageKey: z.string().optional(),
  // An archived course stays readable to its students.
  courseStatus: z.enum(['published', 'archived']),
  status: z.enum(['active', 'completed']),
  progressPercent: z.number(),
  completedAt: z.string().optional(),
  lastActivityAt: z.string().optional(),
  enrolledAt: z.string(),
  // Null once every lesson is complete, or when the course has none.
  nextLesson: NextLessonSchema.nullable(),
  // Items added to lessons the student had completed (#148 7f).
  newItemCount: z.number(),
});

export type IMyEnrolment = z.output<typeof MyEnrolmentSchema>;

// One page of the caller's enrolments of the asked status, most recently
// active first (last activity, else when they enrolled), then by course.
export const MyEnrolmentsOutputSchema = z.object({
  items: z.array(MyEnrolmentSchema),
  // Null on the last page.
  nextCursor: z.string().nullable(),
  // Enrolments that aren't dropped, per status, over all of them.
  counts: z.object({ active: z.number().int(), completed: z.number().int() }),
  // Every enrolment that isn't dropped, so the home page can leave them out
  // of "Courses to start".
  enrolledCourseIds: z.array(z.string()),
});

export type IMyEnrolmentsOutput = z.output<typeof MyEnrolmentsOutputSchema>;
