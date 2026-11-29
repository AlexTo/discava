/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
// @vitest-environment node
import { CourseOutlineTooLargeError } from '@discava/core-table';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rebuild } = vi.hoisted(() => ({ rebuild: vi.fn() }));

vi.mock('@discava/core-table', async (importActual) => {
  const actual = await importActual<typeof import('@discava/core-table')>();
  return {
    ...actual,
    createCoreTableService: async () => ({}),
    rebuildCourseOutline: rebuild,
  };
});

const { courseOutline } = await import('./course-outline.js');

type Event = Parameters<typeof courseOutline>[0];

const shown = { visibility: 'visible' };
const lessonChange = (courseId: string, order = 1): Event['Records'][number] =>
  ({
    eventName: 'MODIFY',
    dynamodb: {
      OldImage: { __edb_e__: 'lesson', courseId, ...shown, order },
      NewImage: { __edb_e__: 'lesson', courseId, ...shown, order: order + 1 },
    },
  }) as never;
const bodyChange = (courseId: string): Event['Records'][number] =>
  ({
    eventName: 'MODIFY',
    dynamodb: {
      OldImage: { __edb_e__: 'contentItem', courseId, ...shown, body: 'a' },
      NewImage: { __edb_e__: 'contentItem', courseId, ...shown, body: 'b' },
    },
  }) as never;
const removed = (courseId: string): Event['Records'][number] =>
  ({
    eventName: 'REMOVE',
    dynamodb: { OldImage: { __edb_e__: 'contentItem', courseId, ...shown } },
  }) as never;
const run = (...Records: Event['Records']) =>
  courseOutline({ Records } as Event);

beforeEach(() => {
  rebuild.mockReset();
  rebuild.mockResolvedValue(undefined);
});

describe('courseOutline', () => {
  it('rebuilds each course of five records once', async () => {
    await run(
      lessonChange('a'),
      lessonChange('a', 3),
      removed('a'),
      lessonChange('b'),
      removed('b'),
    );
    expect(rebuild.mock.calls.map((c) => c[1]).sort()).toEqual(['a', 'b']);
  });

  it('rebuilds nothing for changes that leave the outline as it was', async () => {
    await run(bodyChange('a'), bodyChange('b'));
    expect(rebuild).not.toHaveBeenCalled();
  });

  it('rebuilds the other courses when one fails, then rejects the batch', async () => {
    rebuild.mockImplementation(async (_table, courseId: string) => {
      if (courseId === 'a') throw new Error('boom');
    });
    await expect(run(lessonChange('a'), lessonChange('b'))).rejects.toThrow(
      /1 of 2 courses: a/,
    );
    expect(rebuild).toHaveBeenCalledTimes(2);
  });

  it('rejects the batch when an outline is too large', async () => {
    rebuild.mockRejectedValue(new CourseOutlineTooLargeError('a', 500_000));
    await expect(run(lessonChange('a'))).rejects.toThrow(/outline of 1 of 1/);
  });
});
