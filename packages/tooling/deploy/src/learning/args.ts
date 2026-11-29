/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The course ids to rebuild outlines for: every argument, each a plain id.
 * No ids means every course. Throws on a malformed one, so a typo can't
 * rebuild nothing quietly.
 */
export const parseOutlineCourseIds = (args: string[]): string[] => {
  // `nx run ... -- <courseId>` may pass the separator through.
  const ids = args.filter((arg) => arg !== '--');
  const bad = ids.find((id) => !/^[A-Za-z0-9_-]+$/.test(id));
  if (bad !== undefined) {
    throw new Error(
      `"${bad}" is not a course id. Usage: rebuild-course-outlines [<courseId> ...]`,
    );
  }
  return [...new Set(ids)];
};
