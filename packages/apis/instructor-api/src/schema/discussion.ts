/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { entityId } from '@discava/common-server-utils/entity-id';
import { z } from 'zod';

// specs/_archive/20261116-013334-lesson-discussions/contracts/instructor-api-discussion.md.
// DiscussionPost is core-api's, as an instructor sees it: always the content
// (a deleted post has none) and `reportCount`, never the reporters.

export const DiscussionPostSchema = z.object({
  postId: entityId().max(128),
  threadId: entityId().max(128),
  kind: z.enum(['question', 'reply']),
  state: z.enum(['shown', 'hidden', 'deleted']),
  authorName: z.string(),
  authorIsInstructor: z.boolean(),
  title: z.string().optional(),
  body: z.string().optional(),
  createdAt: z.string(),
  voteCount: z.number(),
  replyCount: z.number().optional(),
  accepted: z.boolean().optional(),
  answered: z.boolean().optional(),
  mine: z.boolean(),
  reportCount: z.number(),
});

export type IDiscussionPost = z.output<typeof DiscussionPostSchema>;

// The queue's rows carry their lesson's ids, which the moderation calls need.
export const QueuePostSchema = DiscussionPostSchema.extend({
  moduleId: entityId().max(128),
  lessonId: entityId().max(128),
  lessonTitle: z.string(),
});

export type IQueuePost = z.output<typeof QueuePostSchema>;

export const QueueInputSchema = z.object({
  courseId: entityId().min(1).max(128),
  cursor: z.string().min(1).optional(),
});

export const QueueOutputSchema = z.object({
  items: z.array(QueuePostSchema),
  cursor: z.string().optional(),
});

export const ModerateInputSchema = z.object({
  courseId: entityId().min(1).max(128),
  moduleId: entityId().min(1).max(128),
  lessonId: entityId().min(1).max(128),
  threadId: entityId().min(1).max(128),
  postId: entityId().min(1).max(128),
});

export const HidePostInputSchema = ModerateInputSchema;
export const UnhidePostInputSchema = ModerateInputSchema;
export const RemovePostInputSchema = ModerateInputSchema;
export const DismissReportsInputSchema = ModerateInputSchema;
