/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { callerFor } from '@discava/common-server-utils/trpc-testing';
import { buildCourseOutline } from '@discava/core-table';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../init.js';
import { myEnrolments } from './my-enrolments.js';
import { takenDown } from './taken-down-course.fixtures.js';

// Per course: its record and curriculum, from which its outline is built.
// Per user: enrolments, progress and
// completions.
const { db, queries, inFlight, batchCalls, returned } = vi.hoisted(() => ({
  db: {
    courses: {} as Record<string, any>,
    modules: {} as Record<string, any[]>,
    lessons: {} as Record<string, any[]>,
    items: {} as Record<string, any[]>,
    enrolments: [] as any[],
    progress: [] as any[],
    completions: {} as Record<string, any[]>,
    // Courses whose outline was never built.
    noOutline: new Set<string>(),
    // Keys the first batch get leaves unprocessed.
    unprocessedOnce: [] as string[],
    unprocessedAlways: [] as string[],
  },
  inFlight: { now: 0, peak: 0 },
  // The stored size of everything the course reads returned, in bytes.
  returned: { bytes: 0 },
  batchCalls: [] as { entity: string; keys: string[] }[],
  queries: [] as { entity: string; key: Record<string, unknown> }[],
}));

const query = (entity: string, rows: (key: any) => any[]) => ({
  query: {
    primary: (key: any) => ({
      go: vi.fn(async () => {
        queries.push({ entity, key });
        inFlight.now++;
        inFlight.peak = Math.max(inFlight.peak, inFlight.now);
        await new Promise((resolve) => setTimeout(resolve, 1));
        inFlight.now--;
        const data = rows(key);
        returned.bytes += JSON.stringify(data).length;
        return { data };
      }),
    }),
  },
});

// ElectroDB's batch get: results unordered, some keys possibly unprocessed.
const batchGet = (
  entity: string,
  read: (courseId: string) => any | undefined,
) => {
  let first = true;
  return (keys: { courseId: string }[]) => ({
    go: async () => {
      batchCalls.push({ entity, keys: keys.map((k) => k.courseId) });
      const held = new Set([
        ...db.unprocessedAlways,
        ...(first ? db.unprocessedOnce : []),
      ]);
      first = false;
      const data = keys
        .filter(({ courseId }) => !held.has(courseId))
        .map(({ courseId }) => read(courseId))
        .filter((record) => record !== undefined)
        .reverse();
      returned.bytes += JSON.stringify(data).length;
      return {
        data,
        unprocessed: keys.filter(({ courseId }) => held.has(courseId)),
      };
    },
  });
};

vi.mock('@discava/core-table', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@discava/core-table')>()),
  createCoreTableService: vi.fn(async () => ({
    entities: {
      enrolment: {
        query: {
          byUser: () => ({ go: async () => ({ data: db.enrolments }) }),
        },
      },
      // Rows that name a course are only returned for it, as the real query does.
      progress: query('progress', ({ courseId }) =>
        db.progress.filter((row) => !row.courseId || row.courseId === courseId),
      ),
      course: {
        get: batchGet('course', (courseId) => db.courses[courseId]),
      },
      courseOutline: {
        get: batchGet('courseOutline', (courseId) =>
          db.courses[courseId] && !db.noOutline.has(courseId)
            ? {
                courseId,
                modules: buildCourseOutline({
                  modules: db.modules[courseId] ?? [],
                  lessons: db.lessons[courseId] ?? [],
                  contentItems: db.items[courseId] ?? [],
                }),
              }
            : undefined,
        ),
      },
      module: query('module', ({ courseId }) => db.modules[courseId] ?? []),
      lesson: query('lesson', ({ courseId }) => db.lessons[courseId] ?? []),
      contentItem: query(
        'contentItem',
        ({ courseId }) => db.items[courseId] ?? [],
      ),
      itemCompletion: query(
        'itemCompletion',
        ({ courseId }) => db.completions[courseId] ?? [],
      ),
    },
  })),
}));

const router = t.router({ myEnrolments });
const USER_SUB = 'student-1';
const call = (
  input: {
    status?: 'active' | 'completed';
    cursor?: string;
    limit?: number;
  } = {},
) =>
  callerFor(router, { sub: USER_SUB }).myEnrolments({
    status: 'active',
    ...input,
  });

const shown = { visibility: 'visible' };

// A course with two modules: m1 (order 1) holding l1 and l2, m2 (order 2)
// holding l3; each lesson holding one item.
const addCourse = (
  courseId: string,
  overrides: Record<string, unknown> = {},
) => {
  db.courses[courseId] = {
    courseId,
    title: `Course ${courseId}`,
    status: 'published',
    ...overrides,
  };
  db.modules[courseId] = [
    { moduleId: `${courseId}-m2`, title: 'Unit 2', order: 2, ...shown },
    { moduleId: `${courseId}-m1`, title: 'Unit 1', order: 1, ...shown },
  ];
  db.lessons[courseId] = [
    {
      moduleId: `${courseId}-m1`,
      lessonId: `${courseId}-l2`,
      title: 'Lesson 2',
      order: 2,
      ...shown,
    },
    {
      moduleId: `${courseId}-m1`,
      lessonId: `${courseId}-l1`,
      title: 'Lesson 1',
      order: 1,
      ...shown,
    },
    {
      moduleId: `${courseId}-m2`,
      lessonId: `${courseId}-l3`,
      title: 'Lesson 3',
      order: 1,
      ...shown,
    },
  ];
  db.items[courseId] = ['l1', 'l2', 'l3'].map((l) => ({
    moduleId: l === 'l3' ? `${courseId}-m2` : `${courseId}-m1`,
    lessonId: `${courseId}-${l}`,
    contentItemId: `${courseId}-${l}-item`,
    ...shown,
  }));
};

const enrol = (courseId: string, overrides: Record<string, unknown> = {}) =>
  db.enrolments.push({
    courseId,
    userId: USER_SUB,
    status: 'active',
    progressPercent: 0,
    createdAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  });

const completeLesson = (lessonId: string, courseId?: string) =>
  db.progress.push({
    userId: USER_SUB,
    courseId,
    lessonId,
    status: 'completed',
  });

beforeEach(() => {
  for (const key of [
    'courses',
    'modules',
    'lessons',
    'items',
    'completions',
  ] as const) {
    db[key] = {};
  }
  db.enrolments = [];
  db.progress = [];
  db.noOutline = new Set();
  db.unprocessedOnce = [];
  db.unprocessedAlways = [];
  queries.length = 0;
  batchCalls.length = 0;
  inFlight.now = 0;
  inFlight.peak = 0;
  returned.bytes = 0;
});

describe('course.myEnrolments', () => {
  it('continues each course at its first lesson not completed, in course order', async () => {
    addCourse('c1');
    enrol('c1', {
      progressPercent: 33,
      lastActivityAt: '2026-10-05T00:00:00.000Z',
    });
    completeLesson('c1-l1');
    db.completions.c1 = [{ contentItemId: 'c1-l1-item' }];

    const { items } = await call();

    expect(items).toEqual([
      expect.objectContaining({
        courseId: 'c1',
        title: 'Course c1',
        courseStatus: 'published',
        status: 'active',
        progressPercent: 33,
        lastActivityAt: '2026-10-05T00:00:00.000Z',
        enrolledAt: '2026-10-01T00:00:00.000Z',
        nextLesson: {
          lessonId: 'c1-l2',
          title: 'Lesson 2',
          moduleTitle: 'Unit 1',
          moduleIndex: 0,
        },
        newItemCount: 0,
      }),
    ]);
  });

  it('skips lessons students can’t see', async () => {
    addCourse('c1');
    enrol('c1');
    db.lessons.c1[1].visibility = 'hidden'; // Lesson 1
    db.modules.c1[1].archivedAt = '2026-10-02'; // Unit 1, and so Lesson 2

    const [course] = (await call()).items;

    expect(course.nextLesson).toMatchObject({
      lessonId: 'c1-l3',
      moduleTitle: 'Unit 2',
      moduleIndex: 0,
    });
  });

  it('leaves out dropped enrolments, and lists the most recently active first', async () => {
    for (const id of ['c1', 'c2', 'c3']) {
      addCourse(id);
    }
    enrol('c1', { lastActivityAt: '2026-10-03T00:00:00.000Z' });
    // Never active: ordered by when they enrolled.
    enrol('c2', { createdAt: '2026-10-04T00:00:00.000Z' });
    enrol('c3', {
      status: 'dropped',
      lastActivityAt: '2026-10-09T00:00:00.000Z',
    });

    const { items } = await call();

    expect(items.map((item) => item.courseId)).toEqual(['c2', 'c1']);
  });

  it('counts items added to lessons the student had completed', async () => {
    addCourse('c1');
    enrol('c1', {
      status: 'completed',
      progressPercent: 75,
      completedAt: '2026-10-06T00:00:00.000Z',
    });
    for (const lesson of ['c1-l1', 'c1-l2', 'c1-l3']) {
      completeLesson(lesson);
    }
    // Added to Lesson 1 after it was completed.
    db.items.c1.push({
      moduleId: 'c1-m1',
      lessonId: 'c1-l1',
      contentItemId: 'c1-l1-added',
      ...shown,
    });
    db.completions.c1 = ['l1', 'l2', 'l3'].map((l) => ({
      contentItemId: `c1-${l}-item`,
    }));

    const [course] = (await call({ status: 'completed' })).items;

    expect(course).toMatchObject({
      status: 'completed',
      completedAt: '2026-10-06T00:00:00.000Z',
      nextLesson: null,
      newItemCount: 1,
    });
  });

  it('reads completions only for a course with a completed lesson', async () => {
    addCourse('c1');
    enrol('c1');

    await call();

    expect(queries.map((q) => q.entity)).not.toContain('itemCompletion');
    // The student's progress in the course, not across all their courses.
    expect(queries.filter((q) => q.entity === 'progress')).toEqual([
      { entity: 'progress', key: { userId: USER_SUB, courseId: 'c1' } },
    ]);
  });

  it('keeps archived courses, which stay readable', async () => {
    addCourse('c1', { status: 'archived' });
    enrol('c1');

    expect((await call()).items[0].courseStatus).toBe('archived');
  });

  it('keeps a taken-down course, read-only like an archived one', async () => {
    addCourse('c1', takenDown({}));
    enrol('c1');

    expect((await call()).items[0].courseStatus).toBe('archived');
  });

  it('returns no order of a paid enrolment', async () => {
    addCourse('c1');
    enrol('c1', { orderId: 'order-secret' });

    const result = await call();
    expect(result.items).toHaveLength(1);
    expect(JSON.stringify(result)).not.toContain('order-secret');
    expect(result.items[0]).not.toHaveProperty('orderId');
  });

  it('gives a course with no outline no next lesson and no new items, and reads nothing more for it', async () => {
    addCourse('c1');
    enrol('c1');
    completeLesson('c1-l1');
    db.noOutline.add('c1');

    const [course] = (await call()).items;

    expect(course).toMatchObject({ nextLesson: null, newItemCount: 0 });
    expect(queries.map((q) => q.entity)).not.toContain('itemCompletion');
  });

  it('still yields every card when the first batch get leaves keys unprocessed', async () => {
    for (const id of ['c1', 'c2']) {
      addCourse(id);
      enrol(id);
    }
    db.unprocessedOnce = ['c2'];

    const { items } = await call();

    expect(items.map((item) => item.courseId).sort()).toEqual(['c1', 'c2']);
    expect(items.every((item) => item.nextLesson !== null)).toBe(true);
  });

  it('fails the request when keys stay unprocessed', async () => {
    addCourse('c1');
    enrol('c1');
    db.unprocessedAlways = ['c1'];

    await expect(call()).rejects.toThrow();
  });

  it('puts results returned out of order on the right cards', async () => {
    for (const id of ['c1', 'c2', 'c3']) {
      addCourse(id);
    }
    enrol('c1', { lastActivityAt: '2026-10-03T00:00:00.000Z' });
    enrol('c2', { lastActivityAt: '2026-10-02T00:00:00.000Z' });
    enrol('c3', { lastActivityAt: '2026-10-01T00:00:00.000Z' });
    completeLesson('c2-l1');

    const { items } = await call();

    expect(
      items.map((i) => [i.courseId, i.title, i.nextLesson?.lessonId]),
    ).toEqual([
      ['c1', 'Course c1', 'c1-l1'],
      ['c2', 'Course c2', 'c2-l2'],
      ['c3', 'Course c3', 'c3-l1'],
    ]);
  });

  it('never reads a module, lesson or content item', async () => {
    addCourse('c1');
    enrol('c1');
    completeLesson('c1-l1');

    await call();

    expect(queries.map((q) => q.entity)).toEqual([
      'progress',
      'itemCompletion',
    ]);
    expect(batchCalls.map((c) => c.entity).sort()).toEqual([
      'course',
      'courseOutline',
    ]);
  });

  it('pages 94 enrolments with at most 24 reads in flight (#1130)', async () => {
    for (let i = 0; i < 94; i++) {
      addCourse(`c${i}`);
      enrol(`c${i}`);
      completeLesson(`c${i}-l1`);
    }

    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await call({ limit: 24, cursor });
      seen.push(...page.items.map((item) => item.courseId));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);

    expect(new Set(seen).size).toBe(94);
    expect(seen).toHaveLength(94);
    expect(inFlight.peak).toBeLessThanOrEqual(24);
    expect(batchCalls.every((c) => c.keys.length <= 100)).toBe(true);
  });

  describe('paging', () => {
    // 30 active enrolments, c00 the most recently active, c29 the least.
    const enrolMany = (count: number) => {
      for (let i = 0; i < count; i++) {
        const id = `c${String(i).padStart(2, '0')}`;
        addCourse(id);
        enrol(id, {
          lastActivityAt: new Date(
            Date.UTC(2026, 9, 1) - i * 1000,
          ).toISOString(),
        });
      }
    };
    const ids = (page: { items: { courseId: string }[] }) =>
      page.items.map((item) => item.courseId);

    it('pages 30 enrolments: first, middle and last pages', async () => {
      enrolMany(30);

      const first = await call();
      const middle = await call({ cursor: first.nextCursor ?? undefined });
      const last = await call({ cursor: middle.nextCursor ?? undefined });

      expect(ids(first)).toEqual(
        Array.from({ length: 12 }, (_, i) => `c${String(i).padStart(2, '0')}`),
      );
      expect(ids(middle)[0]).toBe('c12');
      expect(ids(middle)).toHaveLength(12);
      expect(ids(last)).toHaveLength(6);
      expect(ids(last).at(-1)).toBe('c29');
      expect(first.nextCursor).not.toBeNull();
      expect(middle.nextCursor).not.toBeNull();
      expect(last.nextCursor).toBeNull();
    });

    it('has no next cursor when the last page is exactly full', async () => {
      enrolMany(12);

      expect((await call()).nextCursor).toBeNull();
    });

    it('counts enrolments that are not on the page, and lists enrolled courses', async () => {
      enrolMany(14);
      addCourse('done');
      enrol('done', { status: 'completed' });
      addCourse('gone');
      enrol('gone', { status: 'dropped' });

      const page = await call();

      expect(page.items).toHaveLength(12);
      expect(page.counts).toEqual({ active: 14, completed: 1 });
      expect(page.enrolledCourseIds).toHaveLength(15);
      expect(page.enrolledCourseIds).toContain('done');
      expect(page.enrolledCourseIds).not.toContain('gone');
      expect(
        (await call({ status: 'completed' })).items.map((i) => i.courseId),
      ).toEqual(['done']);
    });

    it('rejects an invalid cursor', async () => {
      await expect(call({ cursor: 'not-a-cursor' })).rejects.toMatchObject({
        code: 'BAD_REQUEST',
        message: 'Invalid cursor',
      });
    });

    it('rejects a limit of 25', async () => {
      await expect(call({ limit: 25 })).rejects.toThrow();
    });

    it('skips a draft course and still fills the page', async () => {
      enrolMany(5);
      db.courses.c01.status = 'draft';

      const page = await call({ limit: 3 });

      expect(ids(page)).toEqual(['c00', 'c02', 'c03']);
      expect(page.nextCursor).not.toBeNull();
      expect(
        ids(await call({ limit: 3, cursor: page.nextCursor ?? undefined })),
      ).toEqual(['c04']);
    });

    it('does not show a course twice when its activity changes between pages', async () => {
      enrolMany(4);
      const first = await call({ limit: 2 });
      expect(ids(first)).toEqual(['c00', 'c01']);
      // The learner finishes something in c03, so it is now the newest.
      db.enrolments.find((e) => e.courseId === 'c03').lastActivityAt =
        '2027-01-01T00:00:00.000Z';

      const second = await call({
        limit: 2,
        cursor: first.nextCursor ?? undefined,
      });

      expect(ids(second)).toEqual(['c02']);
      expect([...ids(first), ...ids(second)]).toEqual(['c00', 'c01', 'c02']);
    });
  });

  describe('cost of a page', () => {
    // Every course is the same size, so only the number of enrolments differs.
    const enrolMany = (count: number) => {
      for (let i = 0; i < count; i++) {
        const courseId = `c${String(i).padStart(3, '0')}`;
        addCourse(courseId);
        enrol(courseId, {
          // Newest first in id order, so the first page is the same courses.
          lastActivityAt: new Date(
            Date.UTC(2026, 9, 1) - i * 1000,
          ).toISOString(),
        });
        completeLesson(`${courseId}-l1`, courseId);
        db.completions[courseId] = [{ contentItemId: `${courseId}-l1-item` }];
      }
    };
    // The requests a page makes, apart from A1 (the enrolment list).
    const requests = () => [
      ...queries.map(({ entity, key }) => `${entity} ${JSON.stringify(key)}`),
      ...batchCalls.map(
        ({ entity, keys }) => `${entity} ${[...keys].sort().join(',')}`,
      ),
    ];

    it('makes the same requests for 12 enrolments as for 150', async () => {
      enrolMany(12);
      await call();
      const small = requests().sort();
      const smallBytes = returned.bytes;

      queries.length = 0;
      batchCalls.length = 0;
      returned.bytes = 0;
      db.enrolments = [];
      db.progress = [];
      enrolMany(150);
      await call();

      expect(small.length).toBeGreaterThan(0);
      expect(requests().sort()).toEqual(small);
      expect(returned.bytes).toBe(smallBytes);
    });

    // A course of `itemCount` text items with 4 KB bodies: 5 items to a
    // lesson, 5 lessons to a module.
    const addLargeCourse = (courseId: string, itemCount: number) => {
      const lessonCount = Math.ceil(itemCount / 5);
      db.courses[courseId] = {
        courseId,
        title: `Course ${courseId}`,
        status: 'published',
      };
      db.modules[courseId] = Array.from(
        { length: Math.ceil(lessonCount / 5) },
        (_, m) => ({
          moduleId: `${courseId}-m${m}`,
          title: `Module ${m}`,
          order: m,
          ...shown,
        }),
      );
      db.lessons[courseId] = Array.from({ length: lessonCount }, (_, l) => ({
        moduleId: `${courseId}-m${Math.floor(l / 5)}`,
        lessonId: `${courseId}-l${l}`,
        title: `Lesson ${l}`,
        order: l,
        ...shown,
      }));
      db.items[courseId] = Array.from({ length: itemCount }, (_, i) => ({
        moduleId: `${courseId}-m${Math.floor(i / 25)}`,
        lessonId: `${courseId}-l${Math.floor(i / 5)}`,
        contentItemId: `${courseId}-i${i}`,
        title: `Item ${i}`,
        order: i,
        body: 'x'.repeat(4096),
        ...shown,
      }));
    };
    const readPage = async (itemCount: number) => {
      db.courses = {};
      db.enrolments = [];
      db.progress = [];
      returned.bytes = 0;
      for (let i = 0; i < 12; i++) {
        const courseId = `big${i}`;
        addLargeCourse(courseId, itemCount);
        enrol(courseId, {
          lastActivityAt: new Date(
            Date.UTC(2026, 9, 1) - i * 1000,
          ).toISOString(),
        });
        completeLesson(`${courseId}-l0`, courseId);
        db.completions[courseId] = [{ contentItemId: `${courseId}-i0` }];
      }
      await call();
      return returned.bytes;
    };

    it('reads about as much for a 500-item course as for a 20-item one', async () => {
      const small = await readPage(20);
      const large = await readPage(500);
      const curriculum = JSON.stringify([
        db.modules.big0,
        db.lessons.big0,
        db.items.big0,
      ]).length;

      // What the outlines add, per course, is a small part of the curriculum
      // the page used to read (spec SC-002).
      expect(curriculum).toBeGreaterThan(2_000_000);
      expect((large - small) / 12).toBeLessThan(curriculum * 0.1);
      expect(queries.map(({ entity }) => entity)).not.toContain('contentItem');
    });
  });

  it('rejects unauthenticated callers', async () => {
    const anonymous = callerFor(router);

    await expect(
      anonymous.myEnrolments({ status: 'active' }),
    ).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
  });
});
