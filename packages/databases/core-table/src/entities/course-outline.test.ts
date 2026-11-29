/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { useCoreTable } from '../test-support/core-table.js';
import { createCourseEntity } from './course.js';
import { createCourseOutlineEntity } from './course-outline.js';

let outline: Awaited<ReturnType<typeof createCourseOutlineEntity>>;
let course: Awaited<ReturnType<typeof createCourseEntity>>;
beforeAll(async () => {
  outline = await createCourseOutlineEntity();
  course = await createCourseEntity();
});

const coreTable = useCoreTable();

const record = {
  courseId: 'course-1',
  modules: [
    {
      moduleId: 'm1',
      title: 'Module',
      lessons: [{ lessonId: 'l1', title: 'Lesson', itemIds: ['i1'] }],
    },
  ],
  builtAt: '2026-11-29T00:00:00.000Z',
};

const keysOf = (params: unknown) => {
  const { Item, Key } = params as {
    Item?: Record<string, string>;
    Key?: Record<string, string>;
  };
  const keys = Item ?? Key!;
  return { pk: keys.pk, sk: keys.sk };
};

describe('courseOutline', () => {
  it('is one record per course, in the course partition', () => {
    const created = keysOf(outline.create(record).params());
    const read = keysOf(outline.get({ courseId: 'course-1' }).params());
    expect(created).toEqual(read);
    expect(created.pk).toBe(
      keysOf(course.get({ courseId: 'course-1' }).params()).pk,
    );
  });

  it('has a fixed sort key outside the curriculum prefix', () => {
    const { sk } = keysOf(outline.get({ courseId: 'course-1' }).params());
    expect(sk).toBe('$courseoutline_1');
    expect(sk.startsWith('$curriculum')).toBe(false);
  });

  it('refuses a record without modules or builtAt', () => {
    for (const field of ['modules', 'builtAt']) {
      const partial: Record<string, unknown> = { ...record };
      delete partial[field];
      expect(() => outline.create(partial as never).params()).toThrow();
    }
  });

  it('is not part of the curriculum collection', () => {
    const params = coreTable.collections
      .curriculum({ courseId: 'course-1' })
      .params();
    expect(JSON.stringify(params)).not.toContain('courseoutline');
  });
});
