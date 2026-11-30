/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import type { createCoreTableService } from '@discava/core-table';
import { describe, expect, it } from 'vitest';
import { backfillCourseReviewEvents } from './backfill-course-review-events.js';

type CoreTable = Awaited<ReturnType<typeof createCoreTableService>>;
type Rec = Record<string, any>;

// An in-memory table of courses and review events: the scan of courses, the
// events of one course, and a create.
const fakeTable = (courses: Rec[], events: Rec[] = []) => {
  const coreTable = {
    entities: {
      course: {
        scan: { go: async () => ({ data: courses.map((c) => ({ ...c })) }) },
      },
      courseReviewEvent: {
        query: {
          primary: ({ courseId }: Rec) => ({
            go: async () => ({
              data: events.filter((e) => e.courseId === courseId),
            }),
          }),
        },
        create: (event: Rec) => ({
          go: async () => {
            events.push(event);
            return { data: event };
          },
        }),
      },
    },
  } as unknown as CoreTable;
  return { coreTable, events };
};

const PUBLISHED_AT = '2026-01-15T00:00:00.000Z';
const courses = [
  { courseId: 'c1', status: 'published', publishedAt: PUBLISHED_AT },
  { courseId: 'c2', status: 'published', publishedAt: PUBLISHED_AT },
  { courseId: 'c3', status: 'draft' },
  { courseId: 'c4', status: 'archived', publishedAt: PUBLISHED_AT },
];

describe('backfillCourseReviewEvents', () => {
  it('writes a system published event for each published course with none, and says so', async () => {
    const { coreTable, events } = fakeTable(courses);
    const lines: string[] = [];

    await backfillCourseReviewEvents(coreTable, (line) => lines.push(line));

    expect(events).toMatchObject([
      {
        courseId: 'c1',
        type: 'published',
        actorId: 'system',
        actorRole: 'system',
        occurredAt: PUBLISHED_AT,
      },
      { courseId: 'c2', type: 'published', actorRole: 'system' },
    ]);
    expect(lines).toEqual([
      expect.stringContaining('Backfilled c1'),
      expect.stringContaining('Backfilled c2'),
    ]);
  });

  it('writes once: a second run reports Already recorded and writes nothing', async () => {
    const { coreTable, events } = fakeTable(courses);
    await backfillCourseReviewEvents(coreTable, () => {});
    const lines: string[] = [];

    await backfillCourseReviewEvents(coreTable, (line) => lines.push(line));

    expect(events).toHaveLength(2);
    expect(lines).toEqual([
      expect.stringContaining('Already recorded c1'),
      expect.stringContaining('Already recorded c2'),
    ]);
  });

  it('leaves a course that an approval already published', async () => {
    const { coreTable, events } = fakeTable(courses.slice(0, 1), [
      {
        courseId: 'c1',
        type: 'approved',
        actorId: 'a1',
        actorRole: 'admin',
        occurredAt: PUBLISHED_AT,
        eventId: 'e1',
      },
    ]);
    const lines: string[] = [];

    await backfillCourseReviewEvents(coreTable, (line) => lines.push(line));

    expect(events).toHaveLength(1);
    expect(lines).toEqual([expect.stringContaining('Already recorded c1')]);
  });

  it('reports a total', async () => {
    const { coreTable } = fakeTable(courses);
    const lines: string[] = [];
    const result = await backfillCourseReviewEvents(coreTable, (line) =>
      lines.push(line),
    );
    expect(result).toEqual({ backfilled: 2, alreadyRecorded: 0 });
  });
});
