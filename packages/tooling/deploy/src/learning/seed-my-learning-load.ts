/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  createCoreTableService,
  ensureInstructorProfile,
  rebuildCourseOutline,
} from '@discava/core-table';
import { assertSeedableTable, parseSeedLoadArgs } from './args.js';
import {
  buildLoadSeed,
  cleanLoadSeed,
  LOAD_INSTRUCTOR_HANDLE,
  LOAD_INSTRUCTOR_ID,
  writeLoadSeed,
} from './my-learning-load.js';

// Seeds a development stage for the My Learning load check (SC-001): 150
// published courses (ids `load-0000` to `load-0149`) of 20 modules, 100
// lessons and 500 text items with 4 KB bodies, and the given student's
// enrolment in each, last active over the past 150 days, 30 of them
// completed. Usage:
//   pnpm nx run @discava/tooling-deploy:seed-my-learning-load -- --user <student sub>
//   pnpm nx run @discava/tooling-deploy:seed-my-learning-load -- --user <student sub> --clean
// Needs DISCAVA_DYNAMODB_CORE_TABLE_TABLE_NAME (a development stage's table,
// never a production one) and AWS credentials in the environment.
//
// The courses are published, so search indexing adds them to the stage's
// public catalogue until `--clean` removes them.
let args: ReturnType<typeof parseSeedLoadArgs>;
try {
  assertSeedableTable(process.env.DISCAVA_DYNAMODB_CORE_TABLE_TABLE_NAME);
  args = parseSeedLoadArgs(process.argv.slice(2));
} catch (error) {
  console.error(`[seed-my-learning-load] ${(error as Error).message}`);
  process.exit(1);
}

const coreTable = await createCoreTableService();
const seed = buildLoadSeed({ userId: args.userId });
if (args.clean) {
  await cleanLoadSeed(coreTable, seed);
} else {
  await writeLoadSeed(coreTable, seed, {
    rebuild: (courseId) => rebuildCourseOutline(coreTable, courseId),
    ensureProfile: async () => {
      await ensureInstructorProfile(coreTable, LOAD_INSTRUCTOR_ID, {
        handle: LOAD_INSTRUCTOR_HANDLE,
        fields: { displayName: 'Load check instructor' },
      });
    },
  });
}
