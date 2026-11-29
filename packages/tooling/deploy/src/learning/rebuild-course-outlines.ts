/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  createCoreTableService,
  rebuildCourseOutline,
} from '@discava/core-table';
import { parseOutlineCourseIds } from './args.js';
import { rebuildOutlines } from './rebuild-all.js';

// Rebuilds the outlines of courses from their curriculum: to give courses
// that predate the `course-outline` stream feature their first outline, or to
// repair drift the `course-outline-matches-curriculum` invariant found.
// Usage:
//   pnpm nx run @discava/tooling-deploy:rebuild-course-outlines [-- <courseId> ...]
// With no course ids, every course is rebuilt (a scan of the course entity,
// which is fine outside a user request). Runs against local dev's table, or
// against the table DISCAVA_DYNAMODB_CORE_TABLE_TABLE_NAME names when that is
// set (with AWS credentials in the environment).
if (!process.env.DISCAVA_DYNAMODB_CORE_TABLE_TABLE_NAME) {
  process.env.LOCAL_DEV = 'true';
}

let courseIds: string[];
try {
  courseIds = parseOutlineCourseIds(process.argv.slice(2));
} catch (error) {
  console.error(`[rebuild-course-outlines] ${(error as Error).message}`);
  process.exit(1);
}

const coreTable = await createCoreTableService();
if (courseIds.length === 0) {
  const { data } = await coreTable.entities.course.scan.go({
    pages: 'all',
    attributes: ['courseId'],
  });
  courseIds = data.map(({ courseId }) => courseId);
}

const { failed } = await rebuildOutlines(courseIds, (courseId) =>
  rebuildCourseOutline(coreTable, courseId),
);
if (failed.length > 0) {
  console.error(
    `[rebuild-course-outlines] ${failed.length} failed: ${failed.join(', ')}`,
  );
  process.exit(1);
}
