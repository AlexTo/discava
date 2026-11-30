/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { entityId } from '@discava/common-server-utils/entity-id';
import { z } from 'zod';

export const MyLessonProgressInputSchema = z.object({
  courseId: entityId().max(128),
});

export type IMyLessonProgressInput = z.output<
  typeof MyLessonProgressInputSchema
>;

export const LessonProgressSchema = z.object({
  lessonId: entityId().max(128),
  status: z.enum(['not_started', 'in_progress', 'completed']),
  completedAt: z.string().optional(),
});

export type ILessonProgress = z.output<typeof LessonProgressSchema>;

// The caller's progress in each lesson that has any, as progress
// recalculation last wrote it. A lesson without a record hasn't been started.
// The course-level rollup is on the enrolment (course.myEnrolment).
export const MyLessonProgressOutputSchema = z.object({
  lessons: z.array(LessonProgressSchema),
});

export type IMyLessonProgressOutput = z.output<
  typeof MyLessonProgressOutputSchema
>;
