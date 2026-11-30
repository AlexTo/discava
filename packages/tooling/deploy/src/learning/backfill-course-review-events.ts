/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { fileURLToPath } from 'node:url';
import {
  type createCoreTableService,
  recordPublishedEvent,
} from '@discava/core-table';

type CoreTable = Awaited<ReturnType<typeof createCoreTableService>>;

/**
 * Writes a `published` event, by the system, for every published course that
 * has no `approved`, `restored` or `published` event: courses published
 * before course review existed, which the `course-published-has-approval`
 * invariant would otherwise report. A scan, outside a user request. Logs one
 * line per course, and is safe to run twice: a course with an event is
 * "Already recorded".
 */
export const backfillCourseReviewEvents = async (
  coreTable: CoreTable,
  log: (line: string) => void = console.log,
) => {
  const { data: courses } = await coreTable.entities.course.scan.go({
    pages: 'all',
    attributes: ['courseId', 'status', 'publishedAt'],
  });
  const result = { backfilled: 0, alreadyRecorded: 0 };
  for (const course of courses.filter(({ status }) => status === 'published')) {
    if ((await recordPublishedEvent(coreTable, course)) === 'recorded') {
      result.backfilled++;
      log(`[backfill-course-review-events] Backfilled ${course.courseId}`);
    } else {
      result.alreadyRecorded++;
      log(
        `[backfill-course-review-events] Already recorded ${course.courseId}`,
      );
    }
  }
  return result;
};

// Usage:
//   pnpm nx run @discava/tooling-deploy:backfill-course-review-events
// Runs against local dev's table, or against the table
// DISCAVA_DYNAMODB_CORE_TABLE_TABLE_NAME names when that is set (with AWS
// credentials in the environment).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.env.DISCAVA_DYNAMODB_CORE_TABLE_TABLE_NAME) {
    process.env.LOCAL_DEV = 'true';
  }
  const { createCoreTableService } = await import('@discava/core-table');
  const { backfilled, alreadyRecorded } = await backfillCourseReviewEvents(
    await createCoreTableService(),
  );
  console.log(
    `[backfill-course-review-events] ${backfilled} backfilled, ${alreadyRecorded} already recorded`,
  );
}
