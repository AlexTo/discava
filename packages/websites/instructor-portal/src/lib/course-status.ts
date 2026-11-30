/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

export type CourseStatus =
  | 'Published'
  | 'Draft'
  | 'Waiting for review'
  | 'Taken down'
  | 'Archived';

export type CourseReviewState =
  | 'draft'
  | 'in_review'
  | 'published'
  | 'taken_down'
  | 'archived';

// Exhaustive over the review state: a new state is a type error here, never a
// silently wrong badge.
export const reviewStateLabels: Record<CourseReviewState, CourseStatus> = {
  draft: 'Draft',
  in_review: 'Waiting for review',
  published: 'Published',
  taken_down: 'Taken down',
  archived: 'Archived',
};

export const courseStatusStyles: Record<CourseStatus, string> = {
  Published:
    'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  Draft: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  'Waiting for review':
    'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300',
  'Taken down': 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300',
  Archived: 'bg-muted text-muted-foreground',
};
