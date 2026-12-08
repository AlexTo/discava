/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { callerFor } from '@discava/common-server-utils/trpc-testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../init.js';
import { UpdateCourseInputSchema } from '../schema/index.js';
import { course, INSTRUCTOR_SUB, installDefaults } from './course.fixtures.js';
import { updateCourse } from './course.js';

const {
  courseInstructorGet,
  courseInstructorPatch,
  courseInstructorPatchSet,
  courseInstructorQueryPrimary,
  coursePatch,
  coursePatchGo,
  coursePatchRemove,
  coursePatchSet,
  transactionWrite,
} = await vi.hoisted(async () => (await import('./course.fixtures.js')).spies);

vi.mock('@discava/core-table', async (importActual) => ({
  ...(await importActual<typeof import('@discava/core-table')>()),
  createCoreTableService: vi.fn(async () => ({
    entities: {
      course: { patch: coursePatch },
      courseInstructor: {
        get: courseInstructorGet,
        query: { primary: courseInstructorQueryPrimary },
        patch: courseInstructorPatch,
      },
    },
    transaction: { write: transactionWrite },
  })),
}));

const router = t.router({ updateCourse });

const callAs = (groups: string[] = ['instructor']) =>
  callerFor(router, { sub: INSTRUCTOR_SUB, groups });

beforeEach(installDefaults);

describe('updateCourse', () => {
  const input = { courseId: course.courseId, title: 'A better title' };

  it('rejects callers outside the instructor group before checking membership', async () => {
    await expect(callAs(['student']).updateCourse(input)).rejects.toMatchObject(
      { code: 'FORBIDDEN' },
    );
    expect(courseInstructorGet).not.toHaveBeenCalled();
    expect(coursePatch).not.toHaveBeenCalled();
  });

  it('throws FORBIDDEN when the caller does not teach the course', async () => {
    courseInstructorGet.mockReturnValue({
      go: vi.fn().mockResolvedValue({ data: undefined }),
    });

    await expect(callAs().updateCourse(input)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(coursePatch).not.toHaveBeenCalled();
  });

  it('sets the trimmed title and returns the course', async () => {
    coursePatchGo.mockResolvedValueOnce({
      data: { ...course, title: 'A better title' },
    });

    const result = await callAs().updateCourse({
      ...input,
      title: '  A better title ',
    });

    expect(coursePatch).toHaveBeenCalledWith({ courseId: course.courseId });
    expect(coursePatchSet).toHaveBeenCalledWith({ title: 'A better title' });
    expect(coursePatchRemove).not.toHaveBeenCalled();
    expect(result.title).toBe('A better title');
  });

  it('sets the title and the description together', async () => {
    await callAs().updateCourse({ ...input, description: ' New summary ' });

    expect(coursePatchSet).toHaveBeenCalledWith({
      title: 'A better title',
      description: 'New summary',
    });
  });

  it('changes only the description, keeping the title', async () => {
    await callAs().updateCourse({
      courseId: course.courseId,
      description: 'New summary',
    });

    expect(coursePatchSet).toHaveBeenCalledWith({ description: 'New summary' });
  });

  it('removes a blank description, keeping the title', async () => {
    await callAs().updateCourse({
      courseId: course.courseId,
      description: '  ',
    });

    expect(coursePatchSet).not.toHaveBeenCalled();
    expect(coursePatchRemove).toHaveBeenCalledWith(['description']);
  });

  it('sets a new title and removes a blank description in one write', async () => {
    await callAs().updateCourse({ ...input, description: '' });

    expect(coursePatchSet).toHaveBeenCalledWith({ title: 'A better title' });
    expect(coursePatchRemove).toHaveBeenCalledWith(['description']);
  });

  it.each(['', '   ', '\t\n '])('refuses the blank title %j', async (title) => {
    await expect(
      callAs().updateCourse({ courseId: course.courseId, title }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(coursePatch).not.toHaveBeenCalled();
  });

  it('refuses a request that changes nothing', async () => {
    await expect(
      callAs().updateCourse({ courseId: course.courseId }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(coursePatch).not.toHaveBeenCalled();
  });

  it.each(['draft', 'published', 'archived'] as const)(
    'renames a %s course',
    async (status) => {
      coursePatchGo.mockResolvedValueOnce({
        data: { ...course, status, title: 'A better title' },
      });

      const result = await callAs().updateCourse(input);

      expect(result.status).toBe(status);
    },
  );

  it("moves every instructor's courseUpdatedAt to the course's updatedAt", async () => {
    coursePatchGo.mockResolvedValueOnce({
      data: { ...course, updatedAt: '2024-03-01T00:00:00.000Z' },
    });
    courseInstructorQueryPrimary.mockReturnValue({
      go: vi.fn().mockResolvedValue({
        data: [
          { courseId: course.courseId, instructorId: INSTRUCTOR_SUB },
          { courseId: course.courseId, instructorId: 'co-instructor' },
        ],
      }),
    });

    await callAs().updateCourse(input);

    expect(courseInstructorPatch).toHaveBeenCalledWith({
      courseId: course.courseId,
      instructorId: 'co-instructor',
    });
    expect(courseInstructorPatchSet).toHaveBeenCalledWith({
      courseUpdatedAt: '2024-03-01T00:00:00.000Z',
    });
  });
});

describe('UpdateCourseInputSchema', () => {
  it('refuses a description over 2000 characters', () => {
    expect(
      UpdateCourseInputSchema.safeParse({
        courseId: 'c',
        description: 'a'.repeat(2001),
      }).success,
    ).toBe(false);
  });
});
