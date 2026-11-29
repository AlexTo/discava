/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

// How many courses are rebuilt at once.
const CONCURRENCY = 5;

/**
 * Rebuilds the outline of each course, `CONCURRENCY` at a time. A course that
 * fails is reported and doesn't stop the rest. Returns how many were rebuilt
 * and the ids of those that failed.
 */
export const rebuildOutlines = async (
  courseIds: string[],
  rebuild: (courseId: string) => Promise<void>,
  log: (message: string) => void = console.log,
): Promise<{ rebuilt: number; failed: string[] }> => {
  let next = 0;
  let rebuilt = 0;
  const failed: string[] = [];
  await Promise.all(
    Array.from(
      { length: Math.min(CONCURRENCY, courseIds.length) },
      async () => {
        while (next < courseIds.length) {
          const courseId = courseIds[next++];
          try {
            await rebuild(courseId);
            rebuilt++;
            log(`[rebuild-course-outlines] Rebuilt ${courseId}`);
          } catch (error) {
            failed.push(courseId);
            log(
              `[rebuild-course-outlines] Failed ${courseId}: ${(error as Error).message}`,
            );
          }
        }
      },
    ),
  );
  log(
    `[rebuild-course-outlines] Rebuilt ${rebuilt} of ${courseIds.length} courses`,
  );
  return { rebuilt, failed };
};
