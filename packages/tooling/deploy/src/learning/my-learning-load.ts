/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  type createCoreTableService,
  systemPublishedEvent,
} from '@discava/core-table';

type CoreTable = Awaited<ReturnType<typeof createCoreTableService>>;
type Rec = Record<string, unknown>;

export const LOAD_COURSE_PREFIX = 'load-';
export const LOAD_INSTRUCTOR_ID = 'load-instructor';
// The instructor's public handle, claimed with their profile.
export const LOAD_INSTRUCTOR_HANDLE = 'load-instructor';
// When each seeded course's `published` event happened. Fixed, so `--clean`
// finds the events by key, as it finds everything else.
export const LOAD_PUBLISHED_AT = '2026-01-01T00:00:00.000Z';

export interface LoadSeedOptions {
  userId: string;
  courses?: number;
  modulesPerCourse?: number;
  lessonsPerModule?: number;
  itemsPerLesson?: number;
  bodyBytes?: number;
  // Every nth course is completed by the user.
  completedEvery?: number;
  now?: Date;
}

export interface LoadSeed {
  courses: Rec[];
  courseInstructors: Rec[];
  courseReviewEvents: Rec[];
  modules: Rec[];
  lessons: Rec[];
  contentItems: Rec[];
  enrolments: Rec[];
  progress: Rec[];
  itemCompletions: Rec[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const pad = (n: number, width = 4) => String(n).padStart(width, '0');

/**
 * The records of a load check, with fixed ids so `--clean` can find them: by
 * default 150 published courses of 20 modules, 100 lessons and 500 text
 * items with 4 KB bodies, and the user's enrolment in each, last active 0 to
 * 149 days ago. Every fifth course is completed: every item and lesson, with
 * the progress and counters the invariants expect.
 */
export const buildLoadSeed = ({
  userId,
  courses = 150,
  modulesPerCourse = 20,
  lessonsPerModule = 5,
  itemsPerLesson = 5,
  bodyBytes = 4096,
  completedEvery = 5,
  now = new Date(),
}: LoadSeedOptions): LoadSeed => {
  const seed: LoadSeed = {
    courses: [],
    courseInstructors: [],
    courseReviewEvents: [],
    modules: [],
    lessons: [],
    contentItems: [],
    enrolments: [],
    progress: [],
    itemCompletions: [],
  };
  const stamp = now.toISOString();
  const body = 'x'.repeat(bodyBytes);
  for (let c = 0; c < courses; c++) {
    const courseId = `${LOAD_COURSE_PREFIX}${pad(c)}`;
    const completed = c % completedEvery === 0;
    const activeAt = new Date(
      now.getTime() - Math.floor((c * 150) / courses) * DAY_MS,
    ).toISOString();
    seed.courses.push({
      courseId,
      title: `Load check course ${c + 1}`,
      status: 'published',
      publishedAt: stamp,
      createdAt: stamp,
      updatedAt: stamp,
      lastChildOrder: modulesPerCourse,
      certificatesEnabled: false,
      certificateCriteria: { version: 1, requireQuizPass: false },
      priceAmount: 0,
      priceCurrency: 'USD',
    });
    seed.courseInstructors.push({
      courseId,
      instructorId: LOAD_INSTRUCTOR_ID,
      courseUpdatedAt: stamp,
    });
    // A published course has a publishing event (course-published-has-approval).
    seed.courseReviewEvents.push(
      systemPublishedEvent({
        courseId,
        eventId: `${courseId}-published`,
        occurredAt: LOAD_PUBLISHED_AT,
      }),
    );
    for (let m = 0; m < modulesPerCourse; m++) {
      const moduleId = `${courseId}-m${pad(m, 2)}`;
      seed.modules.push({
        courseId,
        moduleId,
        title: `Module ${m + 1}`,
        order: m + 1,
        visibility: 'visible',
        publishedAt: stamp,
        lastChildOrder: lessonsPerModule,
      });
      for (let l = 0; l < lessonsPerModule; l++) {
        const lessonId = `${moduleId}-l${l}`;
        seed.lessons.push({
          courseId,
          moduleId,
          lessonId,
          title: `Lesson ${m * lessonsPerModule + l + 1}`,
          kind: 'lesson',
          order: l + 1,
          visibility: 'visible',
          publishedAt: stamp,
          lastChildOrder: itemsPerLesson,
        });
        if (completed) {
          seed.progress.push({
            userId,
            courseId,
            lessonId,
            status: 'completed',
            completedAt: activeAt,
          });
        }
        for (let i = 0; i < itemsPerLesson; i++) {
          const contentItemId = `${lessonId}-i${i}`;
          seed.contentItems.push({
            courseId,
            moduleId,
            lessonId,
            contentItemId,
            type: 'text',
            status: 'ready',
            title: `Reading ${i + 1}`,
            body,
            order: i + 1,
            visibility: 'visible',
            publishedAt: stamp,
            studentActivityCount: completed ? 1 : 0,
          });
          if (completed) {
            seed.itemCompletions.push({
              userId,
              courseId,
              moduleId,
              lessonId,
              contentItemId,
              completedAt: activeAt,
            });
          }
        }
      }
    }
    seed.enrolments.push({
      courseId,
      userId,
      status: completed ? 'completed' : 'active',
      progressPercent: completed ? 100 : 0,
      createdAt: activeAt,
      lastActivityAt: activeAt,
      ...(completed ? { completedAt: activeAt } : {}),
    });
  }
  return seed;
};

// The attributes that identify a record of each entity, for deleting it.
export const KEY_FIELDS = {
  course: ['courseId'],
  courseInstructor: ['courseId', 'instructorId'],
  courseReviewEvent: ['courseId', 'occurredAt', 'eventId'],
  module: ['courseId', 'moduleId'],
  lesson: ['courseId', 'moduleId', 'lessonId'],
  contentItem: ['courseId', 'moduleId', 'lessonId', 'contentItemId'],
  enrolment: ['courseId', 'userId'],
  progress: ['userId', 'courseId', 'lessonId'],
  itemCompletion: ['userId', 'courseId', 'lessonId', 'contentItemId'],
  courseOutline: ['courseId'],
  instructorProfile: ['instructorId'],
  profileHandleClaim: ['handle'],
} as const;

type EntityName = keyof typeof KEY_FIELDS;

// The batch writes of an ElectroDB entity, which DynamoDB limits to 25.
interface BatchEntity {
  put: (items: Rec[]) => { go: () => Promise<{ unprocessed?: Rec[] }> };
  delete: (keys: Rec[]) => { go: () => Promise<{ unprocessed?: Rec[] }> };
}
const BATCH = 25;
const CONCURRENCY = 8;
const RETRIES = 5;

const entityOf = (coreTable: CoreTable, name: EntityName) =>
  coreTable.entities[name] as unknown as BatchEntity;

// Runs `write` over `records` in batches of 25, 8 at a time, retrying what
// DynamoDB leaves unprocessed.
const inBatches = async (
  records: Rec[],
  write: (batch: Rec[]) => Promise<Rec[] | undefined>,
) => {
  let next = 0;
  await Promise.all(
    Array.from(
      { length: Math.min(CONCURRENCY, Math.ceil(records.length / BATCH)) },
      async () => {
        while (next < records.length) {
          const start = next;
          next += BATCH;
          let batch = records.slice(start, start + BATCH);
          for (let attempt = 0; batch.length > 0; attempt++) {
            if (attempt > RETRIES) {
              throw new Error(
                `${batch.length} records stayed unprocessed after ${RETRIES} retries`,
              );
            }
            batch = (await write(batch)) ?? [];
          }
        }
      },
    ),
  );
};

const keyOf = (name: EntityName, record: Rec): Rec =>
  Object.fromEntries(KEY_FIELDS[name].map((field) => [field, record[field]]));

// The profile and its handle claim are written by `ensureProfile`, not put.
const PROFILE_ENTITIES = ['instructorProfile', 'profileHandleClaim'] as const;
const WRITE_ORDER = [
  'course',
  'courseInstructor',
  'courseReviewEvent',
  'module',
  'lesson',
  'contentItem',
] as const;
const STUDENT_ORDER = ['enrolment', 'progress', 'itemCompletion'] as const;

const recordsOf = (seed: LoadSeed): Record<EntityName, Rec[]> => ({
  course: seed.courses,
  courseInstructor: seed.courseInstructors,
  courseReviewEvent: seed.courseReviewEvents,
  module: seed.modules,
  lesson: seed.lessons,
  contentItem: seed.contentItems,
  enrolment: seed.enrolments,
  progress: seed.progress,
  itemCompletion: seed.itemCompletions,
  courseOutline: seed.courses.map(({ courseId }) => ({ courseId })),
  instructorProfile: [{ instructorId: LOAD_INSTRUCTOR_ID }],
  profileHandleClaim: [{ handle: LOAD_INSTRUCTOR_HANDLE }],
});

/**
 * Writes the seed: the instructor's profile (through `ensureProfile`), the
 * curriculum, then each course's outline (through `rebuild`, so the
 * invariants hold), then the user's enrolments, progress
 * and completions. Logs each step.
 */
export const writeLoadSeed = async (
  coreTable: CoreTable,
  seed: LoadSeed,
  {
    rebuild,
    ensureProfile,
  }: {
    rebuild: (courseId: string) => Promise<void>;
    ensureProfile: () => Promise<void>;
  },
  log: (message: string) => void = console.log,
) => {
  const records = recordsOf(seed);
  await ensureProfile();
  const put = async (name: EntityName) => {
    const entity = entityOf(coreTable, name);
    await inBatches(
      records[name],
      async (batch) => (await entity.put(batch).go()).unprocessed,
    );
    log(`[seed-my-learning-load] Wrote ${records[name].length} ${name}`);
  };
  for (const name of WRITE_ORDER) {
    await put(name);
  }
  for (const { courseId } of seed.courses) {
    await rebuild(courseId as string);
  }
  log(`[seed-my-learning-load] Built ${seed.courses.length} outlines`);
  for (const name of STUDENT_ORDER) {
    await put(name);
  }
};

/**
 * Deletes everything a seed with the same options wrote, outlines included.
 * The ids are fixed, so nothing is read or scanned.
 */
export const cleanLoadSeed = async (
  coreTable: CoreTable,
  seed: LoadSeed,
  log: (message: string) => void = console.log,
) => {
  const records = recordsOf(seed);
  for (const name of [
    ...STUDENT_ORDER,
    ...[...WRITE_ORDER].reverse(),
    'courseOutline',
    ...PROFILE_ENTITIES,
  ] as EntityName[]) {
    const entity = entityOf(coreTable, name);
    await inBatches(
      records[name].map((record) => keyOf(name, record)),
      async (batch) => (await entity.delete(batch).go()).unprocessed,
    );
    log(`[seed-my-learning-load] Deleted ${records[name].length} ${name}`);
  }
};
