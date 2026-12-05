/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it, vi } from 'vitest';
import {
  buildCourseOutline,
  hasCompletedLesson,
  newItemCountFrom,
  nextLessonFrom,
  type OutlineCurriculum,
  type OutlineModule,
  rebuildCourseOutline,
} from './course-outline.js';
import { CourseOutlineTooLargeError } from './errors.js';

type State = 'visible' | 'hidden' | 'archived';
const shown = (state: State = 'visible', order = 1) => ({
  visibility: state === 'hidden' ? ('hidden' as const) : ('visible' as const),
  ...(state === 'archived' && { archivedAt: '2026-01-01T00:00:00.000Z' }),
  order,
});

describe('buildCourseOutline', () => {
  it('orders by module, lesson and item order, not by input order', () => {
    const outline = buildCourseOutline({
      modules: [
        { moduleId: 'm2', title: 'Two', ...shown('visible', 2) },
        { moduleId: 'm1', title: 'One', ...shown('visible', 1) },
      ],
      lessons: [
        { moduleId: 'm1', lessonId: 'l2', title: 'B', ...shown('visible', 2) },
        { moduleId: 'm1', lessonId: 'l1', title: 'A', ...shown('visible', 1) },
        { moduleId: 'm2', lessonId: 'l3', title: 'C', ...shown('visible', 1) },
      ],
      contentItems: [
        { lessonId: 'l1', contentItemId: 'i2', ...shown('visible', 2) },
        { lessonId: 'l1', contentItemId: 'i1', ...shown('visible', 1) },
      ],
    });
    expect(outline).toEqual([
      {
        moduleId: 'm1',
        title: 'One',
        lessons: [
          { lessonId: 'l1', title: 'A', itemIds: ['i1', 'i2'] },
          { lessonId: 'l2', title: 'B', itemIds: [] },
        ],
      },
      {
        moduleId: 'm2',
        title: 'Two',
        lessons: [{ lessonId: 'l3', title: 'C', itemIds: [] }],
      },
    ]);
  });

  it('leaves out hidden and archived records and their descendants', () => {
    const outline = buildCourseOutline({
      modules: [
        { moduleId: 'm1', title: 'One', ...shown('visible', 1) },
        { moduleId: 'm2', title: 'Hidden', ...shown('hidden', 2) },
        { moduleId: 'm3', title: 'Archived', ...shown('archived', 3) },
      ],
      lessons: [
        { moduleId: 'm1', lessonId: 'l1', title: 'A', ...shown('visible', 1) },
        { moduleId: 'm1', lessonId: 'l2', title: 'B', ...shown('hidden', 2) },
        { moduleId: 'm1', lessonId: 'l3', title: 'C', ...shown('archived', 3) },
        { moduleId: 'm2', lessonId: 'l4', title: 'D', ...shown('visible', 1) },
      ],
      contentItems: [
        { lessonId: 'l1', contentItemId: 'i1', ...shown('visible', 1) },
        { lessonId: 'l1', contentItemId: 'i2', ...shown('hidden', 2) },
        { lessonId: 'l1', contentItemId: 'i3', ...shown('archived', 3) },
        { lessonId: 'l2', contentItemId: 'i4', ...shown('visible', 1) },
        { lessonId: 'l4', contentItemId: 'i5', ...shown('visible', 1) },
      ],
    });
    expect(outline).toEqual([
      {
        moduleId: 'm1',
        title: 'One',
        lessons: [{ lessonId: 'l1', title: 'A', itemIds: ['i1'] }],
      },
    ]);
  });

  it('keeps a visible lesson with no visible items, and a module with no visible lessons', () => {
    const outline = buildCourseOutline({
      modules: [
        { moduleId: 'm1', title: 'One', ...shown('visible', 1) },
        { moduleId: 'm2', title: 'Two', ...shown('visible', 2) },
      ],
      lessons: [
        { moduleId: 'm1', lessonId: 'l1', title: 'A', ...shown('visible', 1) },
        { moduleId: 'm2', lessonId: 'l2', title: 'B', ...shown('hidden', 1) },
      ],
      contentItems: [
        { lessonId: 'l1', contentItemId: 'i1', ...shown('hidden', 1) },
      ],
    });
    expect(outline).toEqual([
      {
        moduleId: 'm1',
        title: 'One',
        lessons: [{ lessonId: 'l1', title: 'A', itemIds: [] }],
      },
      { moduleId: 'm2', title: 'Two', lessons: [] },
    ]);
  });

  it('gives [] for an empty curriculum', () => {
    expect(
      buildCourseOutline({ modules: [], lessons: [], contentItems: [] }),
    ).toEqual([]);
  });
});

const outlineOf = (): { modules: OutlineModule[] } => ({
  modules: [
    {
      moduleId: 'm1',
      title: 'One',
      lessons: [
        { lessonId: 'l1', title: 'A', itemIds: ['i1', 'i2'] },
        { lessonId: 'l2', title: 'B', itemIds: ['i3'] },
      ],
    },
    {
      moduleId: 'm2',
      title: 'Two',
      lessons: [{ lessonId: 'l3', title: 'C', itemIds: ['i4'] }],
    },
  ],
});

describe('nextLessonFrom', () => {
  it('is the first lesson not completed, with its module and index', () => {
    expect(nextLessonFrom(outlineOf(), new Set(['l1']))).toEqual({
      lessonId: 'l2',
      title: 'B',
      moduleTitle: 'One',
      moduleIndex: 0,
    });
    expect(nextLessonFrom(outlineOf(), new Set(['l1', 'l2']))).toEqual({
      lessonId: 'l3',
      title: 'C',
      moduleTitle: 'Two',
      moduleIndex: 1,
    });
  });

  it('is null when every lesson is completed', () => {
    expect(nextLessonFrom(outlineOf(), new Set(['l1', 'l2', 'l3']))).toBeNull();
  });

  it('skips lessons with no visible items', () => {
    const outline = outlineOf();
    outline.modules[0].lessons[1].itemIds = [];
    expect(nextLessonFrom(outline, new Set(['l1']))).toEqual({
      lessonId: 'l3',
      title: 'C',
      moduleTitle: 'Two',
      moduleIndex: 1,
    });
    expect(nextLessonFrom(outline, new Set(['l1', 'l3']))).toBeNull();
  });
});

describe('newItemCountFrom and hasCompletedLesson', () => {
  it('counts uncompleted items of completed lessons, ignoring hidden items', () => {
    const lessons = new Set(['l1']);
    expect(newItemCountFrom(outlineOf(), lessons, new Set(['i1']))).toBe(1);
    // i9 is no longer in the outline.
    expect(
      newItemCountFrom(outlineOf(), lessons, new Set(['i1', 'i2', 'i9'])),
    ).toBe(0);
    expect(newItemCountFrom(outlineOf(), new Set(), new Set())).toBe(0);
  });

  it('knows whether any lesson of the outline is completed', () => {
    expect(hasCompletedLesson(outlineOf(), new Set(['l2']))).toBe(true);
    expect(hasCompletedLesson(outlineOf(), new Set(['gone']))).toBe(false);
  });
});

// A small seeded generator, so a failure can be reproduced.
const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 2 ** 32;
  return seed / 2 ** 32;
};

// Today's algorithm in my-enrolments.ts, as the oracle.
const oracle = (
  curriculum: OutlineCurriculum,
  completedLessonIds: Set<string>,
  done: Set<string>,
) => {
  const visibleModules = curriculum.modules.filter(
    (m) => m.visibility === 'visible' && !m.archivedAt,
  );
  const moduleIds = new Set(visibleModules.map((m) => m.moduleId));
  const visibleLessons = curriculum.lessons.filter(
    (l) =>
      l.visibility === 'visible' && !l.archivedAt && moduleIds.has(l.moduleId),
  );
  const lessonIds = new Set(visibleLessons.map((l) => l.lessonId));
  const visibleItems = curriculum.contentItems.filter(
    (c) =>
      c.visibility === 'visible' && !c.archivedAt && lessonIds.has(c.lessonId),
  );
  const shownModules = visibleModules.slice().sort((a, b) => a.order - b.order);
  const ordered = shownModules.flatMap((module, moduleIndex) =>
    visibleLessons
      .filter((l) => l.moduleId === module.moduleId)
      .sort((a, b) => a.order - b.order)
      .map((lesson) => ({ lesson, module, moduleIndex })),
  );
  // A lesson with no visible items has no progress record to complete.
  const hasItems = (lessonId: string) =>
    visibleItems.some((i) => i.lessonId === lessonId);
  const next = ordered.find(
    ({ lesson }) =>
      hasItems(lesson.lessonId) && !completedLessonIds.has(lesson.lessonId),
  );
  const completedHere = new Set(
    ordered
      .map(({ lesson }) => lesson.lessonId)
      .filter((id) => completedLessonIds.has(id)),
  );
  return {
    next: next
      ? {
          lessonId: next.lesson.lessonId,
          title: next.lesson.title,
          moduleTitle: next.module.title,
          moduleIndex: next.moduleIndex,
        }
      : null,
    count: visibleItems.filter(
      (i) => completedHere.has(i.lessonId) && !done.has(i.contentItemId),
    ).length,
  };
};

describe('parity with the per-card algorithm', () => {
  it('matches for 200 generated curricula and completion sets', () => {
    const random = seeded(1278);
    const pick = (n: number) => Math.floor(random() * n);
    const state = (): State =>
      (['visible', 'visible', 'visible', 'hidden', 'archived'] as const)[
        pick(5)
      ];
    for (let run = 0; run < 200; run++) {
      const curriculum: OutlineCurriculum = {
        modules: [],
        lessons: [],
        contentItems: [],
      };
      for (let m = 0; m < pick(5); m++) {
        const moduleId = `m${m}`;
        curriculum.modules.push({
          moduleId,
          title: `Module ${m}`,
          ...shown(state(), pick(10)),
        });
        for (let l = 0; l < pick(4); l++) {
          const lessonId = `${moduleId}-l${l}`;
          curriculum.lessons.push({
            moduleId,
            lessonId,
            title: `Lesson ${lessonId}`,
            ...shown(state(), pick(10)),
          });
          // Some lessons keep no item at all.
          for (let i = 0; i < pick(4); i++) {
            curriculum.contentItems.push({
              lessonId,
              contentItemId: `${lessonId}-i${i}`,
              ...shown(state(), pick(10)),
            });
          }
        }
      }
      // Orders may tie; the sorts are stable on both sides.
      const completedLessons = new Set(
        curriculum.lessons.filter(() => random() < 0.5).map((l) => l.lessonId),
      );
      const done = new Set(
        curriculum.contentItems
          .filter(() => random() < 0.5)
          .map((i) => i.contentItemId),
      );
      const outline = { modules: buildCourseOutline(curriculum) };
      const expected = oracle(curriculum, completedLessons, done);
      expect(nextLessonFrom(outline, completedLessons)).toEqual(expected.next);
      expect(newItemCountFrom(outline, completedLessons, done)).toBe(
        expected.count,
      );
    }
  });
});

// A fake core table: the curriculum reads and the outline's get, put and
// delete, each recorded.
const fakeTable = ({
  curricula,
  stored,
  course = true,
}: {
  // One curriculum per read, the last repeating.
  curricula: OutlineCurriculum[];
  stored?: { modules: OutlineModule[] };
  course?: boolean;
}) => {
  const calls: { entity: string; op: string; options?: unknown }[] = [];
  let reads = 0;
  let current = stored;
  const at = () => curricula[Math.min(reads, curricula.length - 1)];
  const put = vi.fn(async ({ modules }: { modules: OutlineModule[] }) => {
    current = { modules };
  });
  const table = {
    entities: {
      course: {
        get: () => ({
          go: async (options: unknown) => {
            calls.push({ entity: 'course', op: 'get', options });
            return { data: course ? { courseId: 'c1' } : undefined };
          },
        }),
      },
      module: {
        query: {
          primary: () => ({
            go: async (options: unknown) => {
              calls.push({ entity: 'module', op: 'query', options });
              return { data: at().modules };
            },
          }),
        },
      },
      lesson: {
        query: {
          primary: () => ({
            go: async (options: unknown) => {
              calls.push({ entity: 'lesson', op: 'query', options });
              return { data: at().lessons };
            },
          }),
        },
      },
      contentItem: {
        query: {
          primary: () => ({
            go: async (options: unknown) => {
              calls.push({ entity: 'contentItem', op: 'query', options });
              // The last read of a round: the next round sees the next one.
              const data = at().contentItems;
              reads++;
              return { data };
            },
          }),
        },
      },
      courseOutline: {
        get: () => ({
          go: async (options: unknown) => {
            calls.push({ entity: 'courseOutline', op: 'get', options });
            return { data: current };
          },
        }),
        put: (value: { modules: OutlineModule[] }) => ({
          go: async () => {
            calls.push({ entity: 'courseOutline', op: 'put' });
            return put(value);
          },
        }),
        delete: () => ({
          go: async () => {
            calls.push({ entity: 'courseOutline', op: 'delete' });
            current = undefined;
          },
        }),
      },
    },
  };
  return { table: table as never, calls, put, stored: () => current };
};

const withLesson = (title: string): OutlineCurriculum => ({
  modules: [{ moduleId: 'm1', title: 'One', ...shown('visible', 1) }],
  lessons: [{ moduleId: 'm1', lessonId: 'l1', title, ...shown('visible', 1) }],
  contentItems: [],
});
const expectedOutline = (title: string): OutlineModule[] => [
  {
    moduleId: 'm1',
    title: 'One',
    lessons: [{ lessonId: 'l1', title, itemIds: [] }],
  },
];

describe('rebuildCourseOutline', () => {
  const now = () => new Date('2026-11-29T00:00:00.000Z');

  it('writes the first build', async () => {
    const { table, put } = fakeTable({ curricula: [withLesson('A')] });
    await rebuildCourseOutline(table, 'c1', { now });
    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledWith({
      courseId: 'c1',
      modules: expectedOutline('A'),
      builtAt: '2026-11-29T00:00:00.000Z',
    });
  });

  it('writes nothing when the stored outline is already right', async () => {
    const { table, put } = fakeTable({
      curricula: [withLesson('A')],
      stored: { modules: expectedOutline('A') },
    });
    await rebuildCourseOutline(table, 'c1', { now });
    expect(put).not.toHaveBeenCalled();
  });

  it('runs a second round when the curriculum changed after the write', async () => {
    // Reads: the build (A), then the re-read after the write (B), then B.
    const { table, put, stored } = fakeTable({
      curricula: [withLesson('A'), withLesson('B')],
    });
    await rebuildCourseOutline(table, 'c1', { now });
    expect(put).toHaveBeenCalledTimes(2);
    expect(stored()?.modules).toEqual(expectedOutline('B'));
  });

  it('throws after 3 rounds that each saw a change', async () => {
    const { table, put } = fakeTable({
      curricula: [
        withLesson('A'),
        withLesson('B'),
        withLesson('C'),
        withLesson('D'),
      ],
    });
    await expect(rebuildCourseOutline(table, 'c1', { now })).rejects.toThrow(
      /3 rounds/,
    );
    expect(put).toHaveBeenCalledTimes(3);
  });

  it('deletes the outline of a course that no longer exists', async () => {
    const { table, calls, put } = fakeTable({
      curricula: [withLesson('A')],
      stored: { modules: expectedOutline('A') },
      course: false,
    });
    await rebuildCourseOutline(table, 'c1', { now });
    expect(put).not.toHaveBeenCalled();
    expect(calls.map((c) => c.op)).toContain('delete');
  });

  it('throws CourseOutlineTooLargeError for an outline over 380 KB', async () => {
    const title = 'x'.repeat(200);
    const curriculum: OutlineCurriculum = {
      modules: [{ moduleId: 'm1', title, ...shown('visible', 1) }],
      lessons: Array.from({ length: 1500 }, (_, i) => ({
        moduleId: 'm1',
        lessonId: `0190a000-0000-7000-8000-${String(i).padStart(12, '0')}`,
        title,
        ...shown('visible', i),
      })),
      contentItems: [],
    };
    const { table, put } = fakeTable({ curricula: [curriculum] });
    await expect(rebuildCourseOutline(table, 'c1', { now })).rejects.toThrow(
      CourseOutlineTooLargeError,
    );
    expect(put).not.toHaveBeenCalled();
  });

  it('keeps the spec’s large course under 60 KB', () => {
    const title = 'x'.repeat(200);
    const id = (kind: string, i: number) =>
      `${kind}${String(i).padStart(8, '0')}-0000-7000-8000-000000000000`;
    const outline = buildCourseOutline({
      modules: Array.from({ length: 20 }, (_, m) => ({
        moduleId: id('m', m),
        title,
        ...shown('visible', m),
      })),
      lessons: Array.from({ length: 100 }, (_, l) => ({
        moduleId: id('m', l % 20),
        lessonId: id('l', l),
        title,
        ...shown('visible', l),
      })),
      contentItems: Array.from({ length: 500 }, (_, i) => ({
        lessonId: id('l', i % 100),
        contentItemId: id('i', i),
        ...shown('visible', i),
      })),
    });
    expect(Buffer.byteLength(JSON.stringify(outline))).toBeLessThan(60 * 1024);
  });

  it('makes only the five consistent reads, none of enrolments or students', async () => {
    const { table, calls } = fakeTable({
      curricula: [withLesson('A')],
      stored: { modules: expectedOutline('A') },
    });
    await rebuildCourseOutline(table, 'c1', { now });
    expect(calls.map((c) => c.entity).sort()).toEqual([
      'contentItem',
      'course',
      'courseOutline',
      'lesson',
      'module',
    ]);
    for (const { options } of calls) {
      expect(options).toMatchObject({ consistent: true });
    }
  });
});
