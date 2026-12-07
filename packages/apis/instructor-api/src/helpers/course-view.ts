/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { readCourseReviewSettings } from '@discava/common-server-utils/course-review-settings';
import {
  type CoreTable,
  courseReviewState,
  DEFAULT_FIRST_LESSON_PROMPT,
} from '@discava/core-table';
import { TRPCError } from '@trpc/server';
import type {
  ICourseReviewSummary,
  IViewCourseOutput,
} from '../schema/index.js';
import { asPreviewSummary } from './course-preview.js';

const DECISIONS = new Set([
  'approved',
  'changes_requested',
  'taken_down',
  'restored',
]);

// The review part of a course's view: its state, whether this stage requires
// review, and the newest decision on it with who made it. Requested
// changes the instructor has since resubmitted past no longer apply, but a
// takedown stays in force until restored, so only `changes_requested` is
// dropped once a later `submitted` event exists.
export const reviewSummary = async (
  coreTable: CoreTable,
  course: Parameters<typeof courseReviewState>[0] & { courseId: string },
): Promise<ICourseReviewSummary> => {
  const { data: events } = await coreTable.entities.courseReviewEvent.query
    .primary({ courseId: course.courseId })
    .go({ pages: 'all' });
  const lastSubmittedAt = events
    .filter(({ type }) => type === 'submitted')
    .map(({ occurredAt }) => occurredAt)
    .sort()
    .at(-1);
  const [latest] = events
    .filter(
      ({ type, occurredAt }) =>
        DECISIONS.has(type) &&
        !(
          type === 'changes_requested' &&
          lastSubmittedAt !== undefined &&
          occurredAt < lastSubmittedAt
        ),
    )
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  return {
    state: courseReviewState(course),
    required: readCourseReviewSettings().required,
    ...(course.submittedForReviewAt && {
      submittedAt: course.submittedForReviewAt,
    }),
    ...(course.takedown && { takenDown: true }),
    ...(latest && {
      latestDecision: {
        type: latest.type as 'approved',
        at: latest.occurredAt,
        byName: latest.actorName,
        ...(latest.message !== undefined && { message: latest.message }),
      },
    }),
  };
};

// The course editor's view: the whole curriculum, including hidden and
// archived modules, lessons and content items, for instructors teaching the
// course. Students read the course through core-api's course.view, which
// only returns what they may see.
export const loadCourseView = async (
  coreTable: CoreTable,
  courseId: string,
): Promise<IViewCourseOutput> => {
  // Course, its modules, their lessons, and each lesson's content items
  // all share the `curriculum` collection's partition, so one query
  // returns the whole curriculum -- every page of it, since a course's
  // curriculum can exceed a single 1 MB query page.
  const {
    data: {
      course: courses,
      module: modules,
      lesson: lessons,
      contentItem: contentItems,
    },
  } = await coreTable.collections.curriculum({ courseId }).go({ pages: 'all' });
  const [course] = courses;
  if (!course) {
    throw new TRPCError({ code: 'NOT_FOUND' });
  }

  const [{ data: category }, { data: preview }, review] = await Promise.all([
    course.categoryId
      ? coreTable.entities.category.get({ categoryId: course.categoryId }).go()
      : { data: null },
    coreTable.entities.coursePreview.get({ courseId }).go(),
    reviewSummary(coreTable, course),
  ]);

  const byOrder = (a: { order: number }, b: { order: number }) =>
    a.order - b.order;

  // contentItem's ElectroDB-inferred type is flat rather than a union
  // keyed on `type`; the cast bridges that gap to the discriminated-union
  // output type, and the zod output schema validates the shape at runtime.
  return {
    ...course,
    defaultFirstLessonPrompt: DEFAULT_FIRST_LESSON_PROMPT,
    ...(category && {
      category: {
        id: category.categoryId,
        name: category.name,
        archived: category.status === 'archived',
      },
    }),
    ...(preview && { preview: asPreviewSummary(preview) }),
    review,
    modules: modules
      .slice()
      .sort(byOrder)
      .map((module) => ({
        ...module,
        lessons: lessons
          .filter((lesson) => lesson.moduleId === module.moduleId)
          .sort(byOrder)
          .map((lesson) => ({
            ...lesson,
            contentItems: contentItems
              .filter((item) => item.lessonId === lesson.lessonId)
              .sort(byOrder),
          })),
      })),
  } as IViewCourseOutput;
};
