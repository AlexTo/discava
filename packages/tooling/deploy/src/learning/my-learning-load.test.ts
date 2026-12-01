/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  aggregatesOf,
  buildCourseOutline,
  checkTableInvariants,
  contributions,
  type createCoreTableService,
  emptyTableSnapshot,
  funnelContributions,
  sumContributions,
  type TableSnapshot,
} from '@discava/core-table';
import { describe, expect, it, vi } from 'vitest';
import {
  buildLoadSeed,
  cleanLoadSeed,
  inBatches,
  KEY_FIELDS,
  LOAD_COURSE_PREFIX,
  LOAD_INSTRUCTOR_HANDLE,
  LOAD_INSTRUCTOR_ID,
  writeLoadSeed,
} from './my-learning-load.js';

type CoreTable = Awaited<ReturnType<typeof createCoreTableService>>;
type Rec = Record<string, unknown>;

const small = {
  userId: 'student-1',
  courses: 10,
  modulesPerCourse: 2,
  lessonsPerModule: 2,
  itemsPerLesson: 2,
  bodyBytes: 8,
  now: new Date('2026-11-01T00:00:00.000Z'),
};

// An in-memory table: each entity's batch put and delete, keyed by its
// identifying attributes, recording how large each batch was.
const fakeTable = () => {
  const stored = new Map<string, Map<string, Rec>>();
  const batchSizes: number[] = [];
  const entities = Object.fromEntries(
    (Object.keys(KEY_FIELDS) as (keyof typeof KEY_FIELDS)[]).map((name) => {
      const records = new Map<string, Rec>();
      stored.set(name, records);
      const id = (record: Rec) =>
        JSON.stringify(KEY_FIELDS[name].map((field) => record[field]));
      return [
        name,
        {
          put: (items: Rec[]) => ({
            go: async () => {
              batchSizes.push(items.length);
              for (const item of items) {
                records.set(id(item), item);
              }
              return { unprocessed: [] };
            },
          }),
          delete: (keys: Rec[]) => ({
            go: async () => {
              batchSizes.push(keys.length);
              for (const key of keys) {
                records.delete(id(key));
              }
              return { unprocessed: [] };
            },
          }),
        },
      ];
    }),
  );
  // The analytics rows the stream derives: aggregates read through the
  // `analytics` collection, markers through their own query.
  const analyticsNames = [
    'courseStats',
    'periodStats',
    'lessonStats',
    'quizQuestionStats',
    'quizScoreStats',
    'analyticsMarker',
  ];
  const analytics = new Map<string, Rec>();
  for (const name of analyticsNames) {
    (entities as Rec)[name] = {
      delete: (keys: Rec[]) => ({
        go: async () => {
          for (const key of keys) {
            analytics.delete(JSON.stringify([name, key]));
          }
          return { unprocessed: [] };
        },
      }),
      query: {
        primary: ({ courseId }: Rec) => ({
          go: async () => ({
            data: [...analytics.values()].filter(
              (r) => r.name === name && r.courseId === courseId,
            ),
          }),
        }),
      },
    };
  }
  const collections = {
    analytics: ({ courseId }: Rec) => ({
      go: async () => ({
        data: Object.fromEntries(
          analyticsNames.map((name) => [
            name,
            [...analytics.values()].filter(
              (r) => r.name === name && r.courseId === courseId,
            ),
          ]),
        ),
      }),
    }),
  };
  return {
    coreTable: { entities, collections } as unknown as CoreTable,
    analytics,
    stored,
    batchSizes,
    count: () => [...stored.values()].reduce((n, r) => n + r.size, 0),
  };
};

const snapshotOf = (seed: ReturnType<typeof buildLoadSeed>): TableSnapshot => {
  const snapshot = {
    ...emptyTableSnapshot(),
    courses: seed.courses,
    courseInstructors: seed.courseInstructors,
    courseReviewEvents: seed.courseReviewEvents,
    modules: seed.modules,
    lessons: seed.lessons,
    contentItems: seed.contentItems,
    enrolments: seed.enrolments,
    progress: seed.progress,
    itemCompletions: seed.itemCompletions,
    users: [{ userId: 'student-1' }, { userId: LOAD_INSTRUCTOR_ID }],
    instructorProfiles: [
      {
        instructorId: LOAD_INSTRUCTOR_ID,
        handle: LOAD_INSTRUCTOR_HANDLE,
        displayName: 'Load check instructor',
        version: 1,
      },
    ],
    profileHandleClaims: [
      { handle: LOAD_INSTRUCTOR_HANDLE, instructorId: LOAD_INSTRUCTOR_ID },
    ],
  } as unknown as TableSnapshot;
  const items = aggregatesOf(
    sumContributions([
      ...snapshot.enrolments.map((r) => contributions('enrolment', r)),
      ...snapshot.enrolments.map((enrolled) =>
        funnelContributions(
          snapshot.progress.filter(
            (p) =>
              p.courseId === enrolled.courseId && p.userId === enrolled.userId,
          ),
          enrolled,
        ),
      ),
      ...snapshot.itemCompletions.map((r) =>
        contributions('itemCompletion', r),
      ),
    ]),
  );
  return {
    ...snapshot,
    courseOutlines: snapshot.courses.map(({ courseId }) => ({
      courseId,
      modules: buildCourseOutline({
        modules: snapshot.modules.filter((r) => r.courseId === courseId),
        lessons: snapshot.lessons.filter((r) => r.courseId === courseId),
        contentItems: snapshot.contentItems.filter(
          (r) => r.courseId === courseId,
        ),
      }),
    })),
    courseStats: items
      .filter(({ kind }) => kind === 'courseStats')
      .map(({ courseId, counters }) => ({
        courseId,
        enrolments: 0,
        completed: 0,
        dropped: 0,
        activated: 0,
        promptAnswered: 0,
        promptDismissed: 0,
        ...counters,
      })),
    lessonStats: items
      .filter(({ kind }) => kind === 'lessonStats')
      .map(({ courseId, sk, counters }) => ({
        courseId,
        lessonId: sk.slice('LESSON#'.length),
        inProgress: 0,
        completed: 0,
        ...counters,
      })),
    periodStats: items
      .filter(({ kind }) => kind === 'periodStats')
      .map(({ courseId, sk, counters }) => ({
        courseId,
        periodKey: sk,
        enrolments: 0,
        activeLearners: 0,
        activated: 0,
        ...counters,
      })),
  } as unknown as TableSnapshot;
};

// Writes a seed to the fake, standing in for the instructor's profile.
const write = (
  table: ReturnType<typeof fakeTable>,
  seed: ReturnType<typeof buildLoadSeed>,
  rebuild: (courseId: string) => Promise<void>,
) =>
  writeLoadSeed(
    table.coreTable,
    seed,
    {
      rebuild,
      ensureProfile: async () => {
        table.stored
          .get('instructorProfile')
          ?.set(JSON.stringify([LOAD_INSTRUCTOR_ID]), {
            instructorId: LOAD_INSTRUCTOR_ID,
          });
        table.stored
          .get('profileHandleClaim')
          ?.set(JSON.stringify([LOAD_INSTRUCTOR_HANDLE]), {
            handle: LOAD_INSTRUCTOR_HANDLE,
          });
      },
    },
    () => {},
  );

describe('buildLoadSeed', () => {
  it('by default seeds 150 courses of 20 modules, 100 lessons and 500 items with 4 KB bodies', () => {
    const seed = buildLoadSeed({ userId: 'u' });

    expect(seed.courses).toHaveLength(150);
    expect(seed.modules).toHaveLength(150 * 20);
    expect(seed.lessons).toHaveLength(150 * 100);
    expect(seed.contentItems).toHaveLength(150 * 500);
    expect(seed.contentItems[0].body).toHaveLength(4096);
    expect(
      seed.courses.every((c) =>
        String(c.courseId).startsWith(LOAD_COURSE_PREFIX),
      ),
    ).toBe(true);
    expect(seed.courseInstructors).toHaveLength(150);
  });

  it('enrols the user in each, spreading activity over 150 days, and completes 30', () => {
    const now = new Date('2026-11-01T00:00:00.000Z');
    const { enrolments, progress, itemCompletions } = buildLoadSeed({
      userId: 'u',
      now,
    });

    expect(enrolments).toHaveLength(150);
    const completed = enrolments.filter((e) => e.status === 'completed');
    expect(completed).toHaveLength(30);
    expect(
      completed.every((e) => e.progressPercent === 100 && e.completedAt),
    ).toBe(true);
    expect(progress).toHaveLength(30 * 100);
    expect(itemCompletions).toHaveLength(30 * 500);
    const days = enrolments.map(
      (e) =>
        (now.getTime() - Date.parse(String(e.lastActivityAt))) / 86_400_000,
    );
    expect(Math.min(...days)).toBe(0);
    expect(Math.max(...days)).toBe(149);
  });

  it('gives each published course a published event by the system', () => {
    const seed = buildLoadSeed(small);

    expect(seed.courseReviewEvents).toHaveLength(10);
    expect(seed.courseReviewEvents).toEqual(
      seed.courses.map((course) =>
        expect.objectContaining({
          courseId: course.courseId,
          type: 'published',
          actorId: 'system',
          actorRole: 'system',
        }),
      ),
    );
  });

  it('passes every invariant', () => {
    const violations = checkTableInvariants(snapshotOf(buildLoadSeed(small)));

    expect(violations).toEqual([]);
  });
});

describe('writeLoadSeed and cleanLoadSeed', () => {
  it('writes the seed in batches of at most 25, with an outline per course', async () => {
    const table = fakeTable();
    const seed = buildLoadSeed(small);
    const rebuilt: string[] = [];

    await write(table, seed, async (id) => {
      rebuilt.push(id);
    });

    expect(rebuilt).toEqual(seed.courses.map((c) => c.courseId));
    expect(table.stored.get('contentItem')?.size).toBe(
      seed.contentItems.length,
    );
    expect(table.stored.get('enrolment')?.size).toBe(10);
    expect(table.stored.get('courseReviewEvent')?.size).toBe(10);
    expect(Math.max(...table.batchSizes)).toBeLessThanOrEqual(25);
  });

  it('retries records DynamoDB leaves unprocessed, and fails if they stay', async () => {
    // No jitter, so the backoff waits are zero.
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const seed = buildLoadSeed({ ...small, courses: 1 });
    const table = fakeTable();
    let first = true;
    const course = table.coreTable.entities.course as unknown as {
      put: (items: Rec[]) => { go: () => Promise<{ unprocessed: Rec[] }> };
    };
    const put = course.put;
    course.put = (items) => ({
      go: async () => {
        if (first) {
          first = false;
          return { unprocessed: items };
        }
        return put(items).go();
      },
    });
    await write(table, seed, async () => {});
    expect(table.stored.get('course')?.size).toBe(1);

    course.put = () => ({ go: async () => ({ unprocessed: [{}] }) });
    await expect(write(table, seed, async () => {})).rejects.toThrow(
      /unprocessed/,
    );
    vi.restoreAllMocks();
  });

  it('--clean also removes the analytics rows of the seeded courses only', async () => {
    const table = fakeTable();
    const seed = buildLoadSeed({ ...small, courses: 2 });
    const row = (name: string, courseId: string, rest: Rec) => {
      table.analytics.set(JSON.stringify([name, { courseId, ...rest }]), {
        name,
        courseId,
        ...rest,
      });
    };
    row('courseStats', 'load-0000', {});
    row('lessonStats', 'load-0001', { lessonId: 'l1' });
    row('analyticsMarker', 'load-0001', { markerId: 'FUNNEL#u#l1' });
    row('courseStats', 'real-course', {});

    await cleanLoadSeed(table.coreTable, seed, () => {});

    expect([...table.analytics.values()]).toEqual([
      { name: 'courseStats', courseId: 'real-course' },
    ]);
  });

  it('--clean removes exactly what a seed wrote, and nothing else', async () => {
    const table = fakeTable();
    const seed = buildLoadSeed(small);
    const other = buildLoadSeed({ ...small, userId: 'student-2', courses: 3 });
    // Another learner's enrolment in a seeded course, and a real course.
    const bystanders: [string, Rec][] = [
      ['enrolment', { courseId: 'load-0000', userId: 'student-2' }],
      ['course', { courseId: 'real-course' }],
    ];
    await write(table, seed, async (courseId) => {
      table.stored
        .get('courseOutline')
        ?.set(JSON.stringify([courseId]), { courseId });
    });
    for (const [name, record] of bystanders) {
      const records = table.stored.get(name);
      records?.set(
        JSON.stringify(
          KEY_FIELDS[name as keyof typeof KEY_FIELDS].map((f) => record[f]),
        ),
        record,
      );
    }
    expect(table.count()).toBeGreaterThan(seed.contentItems.length);
    expect(other.enrolments).toHaveLength(3);

    await cleanLoadSeed(table.coreTable, seed, () => {});

    const left = [...table.stored.entries()].flatMap(([name, records]) =>
      [...records.values()].map((record) => [name, record]),
    );
    expect(left).toHaveLength(bystanders.length);
    expect(left).toEqual(expect.arrayContaining(bystanders));
  });
});

describe('inBatches', () => {
  const records = Array.from({ length: 30 }, (_, i) => ({ i }));

  it('retries a throttled batch after a delay, and succeeds', async () => {
    const delays: number[] = [];
    const written: number[] = [];
    let calls = 0;
    await inBatches(
      records,
      async (batch) => {
        calls++;
        if (calls === 1) {
          return batch;
        }
        if (calls === 2) {
          throw Object.assign(new Error('slow down'), {
            name: 'ThrottlingException',
          });
        }
        written.push(batch.length);
        return [];
      },
      async (ms) => {
        delays.push(ms);
      },
    );
    expect(delays).toHaveLength(2);
    expect(delays.every((ms) => ms >= 0)).toBe(true);
    expect(written.reduce((a, b) => a + b, 0)).toBe(30);
  });

  it('retries a throttle that ElectroDB wrapped as the cause', async () => {
    let calls = 0;
    await inBatches(
      records.slice(0, 5),
      async () => {
        calls++;
        if (calls === 1) {
          throw Object.assign(new Error('wrapped'), {
            name: 'ElectroError',
            cause: Object.assign(new Error('slow down'), {
              name: 'ProvisionedThroughputExceededException',
            }),
          });
        }
        return [];
      },
      async () => {},
    );
    expect(calls).toBe(2);
  });

  it('treats a write that returns nothing as fully processed', async () => {
    let calls = 0;
    await inBatches(
      records,
      async () => {
        calls++;
      },
      async () => {},
    );
    expect(calls).toBe(2);
  });

  it('does not retry other errors', async () => {
    await expect(
      inBatches(
        records,
        async () => {
          throw new Error('boom');
        },
        async () => {},
      ),
    ).rejects.toThrow('boom');
  });
});
