/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import type { createCoreTableService } from '../service.js';

type CoreTable = Awaited<ReturnType<typeof createCoreTableService>>;
type TransactionWrites = Parameters<CoreTable['transaction']['write']>[0];
type TransactionEntities = Parameters<TransactionWrites>[0];

// A course's instructors keep a copy of its `updatedAt` as `courseUpdatedAt`,
// the sort key of the by-recency listing. Every writer of a course copies its
// new updatedAt to all of them (checked by `instructor-course-updated-at`).

/**
 * The transaction items that set `courseUpdatedAt` on each of the course's
 * instructors. The course's own patch in the same transaction sets `updatedAt`
 * to the same `updatedAt`, which the course entity accepts from the writer.
 */
export const refreshInstructorCourseUpdatedAtWrites = (
  { courseInstructor }: TransactionEntities,
  courseId: string,
  instructorIds: string[],
  updatedAt: string,
) =>
  instructorIds.map((instructorId) =>
    courseInstructor
      .patch({ courseId, instructorId })
      .set({ courseUpdatedAt: updatedAt })
      .commit(),
  );

/**
 * Copies the course's `updatedAt` to every instructor, after a write that
 * couldn't carry it in its transaction. ElectroDB sets `updatedAt` at write
 * time and a transaction doesn't return it, so pass the value from the write's
 * result, or leave it out to read the course back (nothing happens when the
 * course is gone).
 */
export const refreshInstructorCourseUpdatedAt = async (
  service: CoreTable,
  courseId: string,
  courseUpdatedAt?: string,
): Promise<void> => {
  let updatedAt = courseUpdatedAt;
  if (updatedAt === undefined) {
    const { data: course } = await service.entities.course
      .get({ courseId })
      .go();
    if (!course) {
      return;
    }
    updatedAt = course.updatedAt;
  }
  const { data: instructors } = await service.entities.courseInstructor.query
    .primary({ courseId })
    .go({ pages: 'all' });
  await Promise.all(
    instructors.map(({ instructorId }) =>
      service.entities.courseInstructor
        .patch({ courseId, instructorId })
        .set({ courseUpdatedAt: updatedAt })
        .go(),
    ),
  );
};
