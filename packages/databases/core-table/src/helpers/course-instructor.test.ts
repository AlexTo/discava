/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createFakeCourseService } from '../test-support/course-review-table.js';
import {
  refreshInstructorCourseUpdatedAt,
  refreshInstructorCourseUpdatedAtWrites,
} from './course-instructor.js';

const OLD = '2026-01-01T00:00:00.000Z';
const NEW = '2026-02-01T00:00:00.000Z';

const setup = () => {
  const fake = createFakeCourseService();
  fake.put('course', { courseId: 'c1', status: 'draft', updatedAt: NEW });
  for (const instructorId of ['i1', 'i2']) {
    fake.put('courseInstructor', {
      courseId: 'c1',
      instructorId,
      courseUpdatedAt: OLD,
    });
  }
  fake.put('courseInstructor', {
    courseId: 'c2',
    instructorId: 'i1',
    courseUpdatedAt: OLD,
  });
  return fake;
};

describe('refreshInstructorCourseUpdatedAt', () => {
  it('copies the given updatedAt to every instructor of the course only', async () => {
    const fake = setup();
    await refreshInstructorCourseUpdatedAt(fake.service, 'c1', NEW);
    expect(
      fake.rowsOf('courseInstructor', 'c1').map((r) => r.courseUpdatedAt),
    ).toEqual([NEW, NEW]);
    expect(
      fake.get('courseInstructor', { courseId: 'c2', instructorId: 'i1' }),
    ).toMatchObject({ courseUpdatedAt: OLD });
  });

  it('reads the course back when no updatedAt is given', async () => {
    const fake = setup();
    await refreshInstructorCourseUpdatedAt(fake.service, 'c1');
    expect(
      fake.rowsOf('courseInstructor', 'c1').map((r) => r.courseUpdatedAt),
    ).toEqual([NEW, NEW]);
  });

  it('does nothing for a course that is gone', async () => {
    const fake = setup();
    await expect(
      refreshInstructorCourseUpdatedAt(fake.service, 'gone'),
    ).resolves.toBeUndefined();
  });
});

describe('refreshInstructorCourseUpdatedAtWrites', () => {
  it('builds one patch per instructor, which a transaction applies', async () => {
    const fake = setup();
    const entities = fake.table.entities();
    const items = refreshInstructorCourseUpdatedAtWrites(
      entities as never,
      'c1',
      ['i1', 'i2'],
      NEW,
    );
    expect(items).toHaveLength(2);
    expect(fake.table.succeeds(items as never)).toBe(true);
    expect(
      fake.rowsOf('courseInstructor', 'c1').map((r) => r.courseUpdatedAt),
    ).toEqual([NEW, NEW]);
  });
});
