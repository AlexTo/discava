/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  type CoreTable,
  hasCompletedLesson,
  newItemCountFrom,
  nextLessonFrom,
} from '@discava/core-table';
import { batchGetByCourse, mapLimited } from '../helpers/batch-get.js';
import {
  compareByRecency,
  decodeEnrolmentCursor,
  encodeEnrolmentCursor,
} from '../helpers/enrolment-cursor.js';
import { courseProcedure } from '../init.js';
import {
  type IMyEnrolment,
  MyEnrolmentsInputSchema,
  MyEnrolmentsOutputSchema,
} from '../schema/index.js';

type Enrolment = Awaited<
  ReturnType<
    ReturnType<CoreTable['entities']['enrolment']['query']['byUser']>['go']
  >
>['data'][number];
type Course = Awaited<
  ReturnType<ReturnType<CoreTable['entities']['course']['get']>['go']>
>['data'][number];

// How many courses' progress and completions are read at once.
const CONCURRENCY = 24;

/**
 * One page of the caller's courses, for the signed-in home and My Learning:
 * the enrolments of one status that aren't dropped, with each course's title,
 * the student's progress, the lesson to continue with and how many items were
 * added to lessons they'd completed. Most recently active first.
 *
 * Counts and ordering come from the enrolment records alone. Only the page's
 * courses are read: the course and its outline (batch gets), the student's
 * lesson progress there, and their item completions only if a lesson is
 * completed. The lesson and the count come from the stored outline, never from
 * the curriculum; a course with no outline (not yet built) shows no next
 * lesson and no new items.
 */
export const myEnrolments = courseProcedure
  .input(MyEnrolmentsInputSchema)
  .output(MyEnrolmentsOutputSchema)
  .query(async ({ ctx, input }) => {
    const coreTable = ctx.coreTable;
    const userId = ctx.user.sub;
    const { status, limit } = input;
    const after = input.cursor ? decodeEnrolmentCursor(input.cursor) : null;

    const { data: allEnrolments } = await coreTable.entities.enrolment.query
      .byUser({ userId })
      .go({ pages: 'all' });
    const enrolments = allEnrolments.filter(
      (enrolment) => enrolment.status !== 'dropped',
    );
    const counts = { active: 0, completed: 0 };
    for (const { status: enrolmentStatus } of enrolments) {
      counts[enrolmentStatus === 'completed' ? 'completed' : 'active']++;
    }

    const positionOf = (enrolment: Enrolment) => ({
      recency: enrolment.lastActivityAt ?? enrolment.createdAt,
      courseId: enrolment.courseId,
    });
    const remaining = enrolments
      .filter((enrolment) => enrolment.status === status)
      .sort((a, b) => compareByRecency(positionOf(a), positionOf(b)))
      .filter(
        (enrolment) =>
          !after || compareByRecency(positionOf(enrolment), after) > 0,
      );

    // Fill the page. A course that is missing or a draft is skipped and
    // doesn't count against the limit, so read further enrolments for it.
    const page: { enrolment: Enrolment; course: Course }[] = [];
    let consumed = 0;
    while (page.length < limit && consumed < remaining.length) {
      const batch = remaining.slice(consumed, consumed + limit);
      const courses = await batchGetByCourse(
        (keys) => coreTable.entities.course.get(keys),
        batch.map(({ courseId }) => courseId),
      );
      for (const enrolment of batch) {
        consumed++;
        const course = courses.get(enrolment.courseId);
        // A course can't be deleted or unpublished with students in it,
        // but a list shouldn't fail on one that somehow was.
        if (course && course.status !== 'draft') {
          page.push({ enrolment, course });
          if (page.length === limit) {
            break;
          }
        }
      }
    }
    const last = page.at(-1);
    const nextCursor =
      last && consumed < remaining.length
        ? encodeEnrolmentCursor(positionOf(last.enrolment))
        : null;

    const outlines = await batchGetByCourse(
      (keys) => coreTable.entities.courseOutline.get(keys),
      page.map(({ enrolment }) => enrolment.courseId),
    );

    const items = await mapLimited(
      page,
      CONCURRENCY,
      async ({ enrolment, course }): Promise<IMyEnrolment> => {
        const { courseId } = enrolment;
        const outline = outlines.get(courseId);
        let next = null;
        let newItemCount = 0;
        if (outline) {
          const { data: progress } = await coreTable.entities.progress.query
            .primary({ userId, courseId })
            .go({ pages: 'all' });
          const completedLessonIds = new Set(
            progress
              .filter((lesson) => lesson.status === 'completed')
              .map((lesson) => lesson.lessonId),
          );
          next = nextLessonFrom(outline, completedLessonIds);
          // New items: visible, not completed, in a lesson the student had
          // completed. Only worth a read once some lesson is completed.
          if (hasCompletedLesson(outline, completedLessonIds)) {
            const { data: completions } =
              await coreTable.entities.itemCompletion.query
                .primary({ userId, courseId })
                .go({ pages: 'all', attributes: ['contentItemId'] });
            newItemCount = newItemCountFrom(
              outline,
              completedLessonIds,
              new Set(completions.map((c) => c.contentItemId)),
            );
          }
        }

        return {
          courseId,
          title: course.title,
          ...(course.description && { description: course.description }),
          ...(course.imageKey && { imageKey: course.imageKey }),
          courseStatus: course.status,
          status: enrolment.status === 'completed' ? 'completed' : 'active',
          progressPercent: enrolment.progressPercent ?? 0,
          ...(enrolment.completedAt && {
            completedAt: enrolment.completedAt,
          }),
          ...(enrolment.lastActivityAt && {
            lastActivityAt: enrolment.lastActivityAt,
          }),
          enrolledAt: enrolment.createdAt,
          nextLesson: next,
          newItemCount,
        };
      },
    );
    return {
      items,
      nextCursor,
      counts,
      enrolledCourseIds: enrolments.map(({ courseId }) => courseId),
    };
  });
