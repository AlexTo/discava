/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { entityId } from '@discava/common-server-utils/entity-id';
import { z } from 'zod';
import { CurriculumVisibilitySchema } from './visibility.js';

// An 'assignment' lesson holds exactly one content item, a quiz or an upload
// assignment (#102), and is created through lesson.createQuizAssignment or
// lesson.createUploadAssignment, never lesson.create.
export const LessonKindSchema = z.enum(['lesson', 'assignment']);

export const LessonSchema = z.object({
  lessonId: entityId().max(128),
  moduleId: entityId().max(128),
  courseId: entityId().max(128),
  kind: LessonKindSchema,
  title: z.string(),
  description: z.string().optional(),
  order: z.number(),
  // True only when the record carries the mark; every procedure that returns
  // a lesson passes it through here, so an unmarked lesson (no attribute)
  // reads as false. Marked is not open: see `isOpenFreePreview` in
  // `@discava/core-table`.
  freePreview: z
    .boolean()
    .optional()
    .transform((freePreview) => freePreview === true),
  visibility: CurriculumVisibilitySchema,
  archivedAt: z.string().optional(),
  publishedAt: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type ILesson = z.output<typeof LessonSchema>;

export const CreateLessonInputSchema = z.object({
  courseId: entityId().max(128),
  moduleId: entityId().max(128),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).optional(),
});

export type ICreateLessonInput = z.output<typeof CreateLessonInputSchema>;

export const CreateLessonOutputSchema = LessonSchema;

export type ICreateLessonOutput = z.output<typeof CreateLessonOutputSchema>;

export const UpdateLessonInputSchema = z.object({
  courseId: entityId().max(128),
  moduleId: entityId().max(128),
  lessonId: entityId().max(128),
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(2000).optional(),
});

export type IUpdateLessonInput = z.output<typeof UpdateLessonInputSchema>;

export const UpdateLessonOutputSchema = LessonSchema;

export type IUpdateLessonOutput = z.output<typeof UpdateLessonOutputSchema>;

export const DeleteLessonInputSchema = z.object({
  courseId: entityId().max(128),
  moduleId: entityId().max(128),
  lessonId: entityId().max(128),
});

export type IDeleteLessonInput = z.output<typeof DeleteLessonInputSchema>;

export const DeleteLessonOutputSchema = LessonSchema;

export type IDeleteLessonOutput = z.output<typeof DeleteLessonOutputSchema>;

const LessonKeySchema = z.object({
  courseId: entityId().max(128),
  moduleId: entityId().max(128),
  lessonId: entityId().max(128),
});

export const SetLessonFreePreviewInputSchema = LessonKeySchema.extend({
  freePreview: z.boolean(),
});

export type ISetLessonFreePreviewInput = z.output<
  typeof SetLessonFreePreviewInputSchema
>;

export const SetLessonFreePreviewOutputSchema = LessonSchema;

export type ISetLessonFreePreviewOutput = z.output<
  typeof SetLessonFreePreviewOutputSchema
>;

export const PublishLessonInputSchema = LessonKeySchema;

export type IPublishLessonInput = z.output<typeof PublishLessonInputSchema>;

export const PublishLessonOutputSchema = LessonSchema;

export type IPublishLessonOutput = z.output<typeof PublishLessonOutputSchema>;

export const HideLessonInputSchema = LessonKeySchema;

export type IHideLessonInput = z.output<typeof HideLessonInputSchema>;

export const HideLessonOutputSchema = LessonSchema;

export type IHideLessonOutput = z.output<typeof HideLessonOutputSchema>;

export const RestoreLessonInputSchema = LessonKeySchema;

export type IRestoreLessonInput = z.output<typeof RestoreLessonInputSchema>;

export const RestoreLessonOutputSchema = LessonSchema;

export type IRestoreLessonOutput = z.output<typeof RestoreLessonOutputSchema>;

export const DeleteLessonPermanentlyInputSchema = LessonKeySchema;

export type IDeleteLessonPermanentlyInput = z.output<
  typeof DeleteLessonPermanentlyInputSchema
>;

export const DeleteLessonPermanentlyOutputSchema = LessonSchema;

export type IDeleteLessonPermanentlyOutput = z.output<
  typeof DeleteLessonPermanentlyOutputSchema
>;

export const ReorderLessonsInputSchema = z.object({
  courseId: entityId().max(128),
  moduleId: entityId().max(128),
  lessonIds: z.array(z.string()).min(1),
});

export type IReorderLessonsInput = z.output<typeof ReorderLessonsInputSchema>;

// The module's lessons that aren't archived, in their new order.
export const ReorderLessonsOutputSchema = z.array(LessonSchema);

export type IReorderLessonsOutput = z.output<typeof ReorderLessonsOutputSchema>;
