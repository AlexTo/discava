/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  hasCompletedLesson,
  newItemCountFrom,
  nextLessonFrom,
} from '@discava/core-table';
import { batchGetByCourse, mapLimited } from '../helpers/batch-get.js';
import { courseProcedure } from '../init.js';
import {
  type IMyEnrolment,
  MyEnrolmentsInputSchema,
  MyEnrolmentsOutputSchema,
} from '../schema/index.js';

// How many courses' progress and completions are read at once.
const CONCURRENCY = 24;

/**
 * The caller's courses, for the signed-in home and My Learning: each
 * enrolment that isn't dropped, with its course's title, the student's
 * progress, the lesson to continue with and how many items were added to
 * lessons they'd completed. Most recently active first.
 *
 * The lesson and the count come from the course's stored outline, never from
 * its curriculum. Per course this reads the course and its outline (batch
 * gets), the student's lesson progress there, and their item completions only
 * if a lesson is completed. A course with no outline (not yet built) shows no
 * next lesson and no new items.
 */
export const myEnrolments = courseProcedure
  .input(MyEnrolmentsInputSchema)
  .output(MyEnrolmentsOutputSchema)
  .query(async ({ ctx }) => {
    const coreTable = ctx.coreTable;
    const userId = ctx.user.sub;

    const { data: allEnrolments } = await coreTable.entities.enrolment.query
      .byUser({ userId })
      .go({ pages: 'all' });
    const enrolments = allEnrolments.filter(
      (enrolment) => enrolment.status !== 'dropped',
    );
    const courseIds = enrolments.map(({ courseId }) => courseId);
    const [courses, outlines] = await Promise.all([
      batchGetByCourse(
        (keys) => coreTable.entities.course.get(keys),
        courseIds,
      ),
      batchGetByCourse(
        (keys) => coreTable.entities.courseOutline.get(keys),
        courseIds,
      ),
    ]);

    const items = await mapLimited(
      enrolments,
      CONCURRENCY,
      async (enrolment): Promise<IMyEnrolment | null> => {
        const { courseId } = enrolment;
        const course = courses.get(courseId);
        // A course can't be deleted or unpublished with students in it,
        // but a list shouldn't fail on one that somehow was.
        if (!course || course.status === 'draft') {
          return null;
        }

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

    const recency = (item: IMyEnrolment) =>
      item.lastActivityAt ?? item.enrolledAt;
    return {
      items: items
        .filter((item): item is IMyEnrolment => item !== null)
        .sort((a, b) => recency(b).localeCompare(recency(a))),
    };
  });
