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

export interface SeedLoadArgs {
  userId: string;
  clean: boolean;
}

/**
 * The seeder's arguments: `--user <sub>` (required) and `--clean`. Throws on
 * anything else, so a typo can't seed for nobody.
 */
export const parseSeedLoadArgs = (args: string[]): SeedLoadArgs => {
  const usage =
    'Usage: seed-my-learning-load -- --user <student sub> [--clean]';
  let userId: string | undefined;
  let clean = false;
  const rest = args.filter((arg) => arg !== '--');
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === '--clean') {
      clean = true;
    } else if (arg === '--user') {
      userId = rest[++i];
    } else if (arg.startsWith('--user=')) {
      userId = arg.slice('--user='.length);
    } else {
      throw new Error(`Unknown argument "${arg}". ${usage}`);
    }
  }
  if (!userId || !/^[A-Za-z0-9_-]+$/.test(userId)) {
    throw new Error(`--user needs the student's sub. ${usage}`);
  }
  return { userId, clean };
};

/**
 * The seeder writes thousands of records straight to a table, so it only
 * runs against a development stage's, named in the environment. Throws
 * otherwise.
 */
export const assertSeedableTable = (tableName: string | undefined): string => {
  if (!tableName) {
    throw new Error(
      'DISCAVA_DYNAMODB_CORE_TABLE_TABLE_NAME is not set. This seeds a deployed development stage, never local data.',
    );
  }
  if (/production/i.test(tableName)) {
    throw new Error(
      `Refusing to seed "${tableName}": it looks like a production table.`,
    );
  }
  return tableName;
};
