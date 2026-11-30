/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { entityId } from '@discava/common-server-utils/entity-id';
import { z } from 'zod';

// Where a content item sits in the curriculum: its full key.
export const ContentItemRefSchema = z.object({
  courseId: entityId().max(128),
  moduleId: entityId().max(128),
  lessonId: entityId().max(128),
  contentItemId: entityId().max(128),
});

export type IContentItemRef = z.output<typeof ContentItemRefSchema>;

export const ItemCompletionSchema = ContentItemRefSchema.extend({
  completedAt: z.string(),
});

export type IItemCompletion = z.output<typeof ItemCompletionSchema>;

export const CompleteContentItemInputSchema = ContentItemRefSchema;

export type ICompleteContentItemInput = z.output<
  typeof CompleteContentItemInputSchema
>;

export const CompleteContentItemOutputSchema = ItemCompletionSchema;

export const MyItemCompletionsInputSchema = z.object({
  courseId: entityId().max(128),
});

export type IMyItemCompletionsInput = z.output<
  typeof MyItemCompletionsInputSchema
>;

// Every item the caller has completed in the course, including ones since
// hidden or archived: which still count is decided from the curriculum.
export const MyItemCompletionsOutputSchema = z.object({
  items: z.array(ItemCompletionSchema),
});

export type IMyItemCompletionsOutput = z.output<
  typeof MyItemCompletionsOutputSchema
>;
