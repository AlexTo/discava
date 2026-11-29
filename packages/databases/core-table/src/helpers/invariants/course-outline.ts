/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { isDeepStrictEqual } from 'node:util';
import { buildCourseOutline } from '../course-outline.js';
import { type Violation, violation } from './common.js';
import type { TableSnapshot } from './snapshot.js';

// Every course has exactly one outline, it is what its curriculum builds, and
// no outline outlives its course. The outline is a stored function of the
// curriculum, kept current by the course-outline stream feature.
export const checkCourseOutlineMatchesCurriculum = (
  snapshot: TableSnapshot,
): Violation[] => {
  const name = 'course-outline-matches-curriculum';
  const courseIds = new Set(snapshot.courses.map(({ courseId }) => courseId));
  const forCourse = (courseId: string) =>
    snapshot.courseOutlines.filter((outline) => outline.courseId === courseId);

  const perCourse = [...courseIds].flatMap((courseId) => {
    const outlines = forCourse(courseId);
    if (outlines.length === 0) {
      return [violation(name, { courseId }, 'the course has no outline')];
    }
    if (outlines.length > 1) {
      return [
        violation(
          name,
          { courseId },
          `the course has ${outlines.length} outlines`,
        ),
      ];
    }
    const expected = buildCourseOutline({
      modules: snapshot.modules.filter((r) => r.courseId === courseId),
      lessons: snapshot.lessons.filter((r) => r.courseId === courseId),
      contentItems: snapshot.contentItems.filter(
        (r) => r.courseId === courseId,
      ),
    });
    return isDeepStrictEqual(outlines[0].modules, expected)
      ? []
      : [
          violation(
            name,
            { courseId },
            "the outline is not what the course's curriculum builds",
          ),
        ];
  });

  const orphans = [...new Set(snapshot.courseOutlines.map((o) => o.courseId))]
    .filter((courseId) => !courseIds.has(courseId))
    .map((courseId) =>
      violation(
        name,
        { courseId },
        'an outline exists but its course does not',
      ),
    );
  return [...perCourse, ...orphans];
};

export const COURSE_OUTLINE_CHECKS = [
  {
    name: 'course-outline-matches-curriculum',
    check: checkCourseOutlineMatchesCurriculum,
  },
] as const;
