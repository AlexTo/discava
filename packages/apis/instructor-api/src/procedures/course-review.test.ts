/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { callerFor } from '@discava/common-server-utils/trpc-testing';
import { VersionConflictError } from '@discava/core-table';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../init.js';
import {
  course,
  courseInstructorGet,
  courseReviewEventQueryPrimary,
  curriculumCollection,
  INSTRUCTOR_SUB,
  installDefaults,
  userGet,
  withdrawFromReview,
} from './course.fixtures.js';
import {
  courseReviewHistory,
  withdrawCourseFromReview,
} from './course-review.js';

vi.mock('@discava/core-table', async (importActual) => {
  const spies = (await import('./course.fixtures.js')).spies;
  return {
    ...(await importActual<typeof import('@discava/core-table')>()),
    withdrawCourseFromReview: spies.withdrawFromReview,
    createCoreTableService: vi.fn(async () => ({
      entities: {
        course: { get: spies.courseGet },
        coursePreview: { get: spies.coursePreviewGet },
        user: { get: spies.userGet },
        courseReviewEvent: {
          query: { primary: spies.courseReviewEventQueryPrimary },
        },
        courseInstructor: { get: spies.courseInstructorGet },
      },
      collections: { curriculum: spies.curriculumCollection },
    })),
  };
});

vi.mock('@discava/common-server-utils/course-review-settings', async () => ({
  readCourseReviewSettings: (await import('./course.fixtures.js')).spies
    .readReviewSettings,
}));

const router = t.router({ withdrawCourseFromReview, courseReviewHistory });

const callAs = (groups: string[] = ['instructor'], sub = INSTRUCTOR_SUB) =>
  callerFor(router, { sub, groups });

beforeEach(installDefaults);

const input = { courseId: course.courseId };

describe('withdrawCourseFromReview', () => {
  beforeEach(() =>
    curriculumCollection.mockReturnValue({
      go: vi.fn().mockResolvedValue({
        data: { course: [course], module: [], lesson: [], contentItem: [] },
      }),
    }),
  );

  it('withdraws as the instructor, by name, and returns the course as course.view', async () => {
    withdrawFromReview.mockResolvedValue({ outcome: 'ok', course });

    const result = await callAs().withdrawCourseFromReview(input);

    expect(withdrawFromReview).toHaveBeenCalledWith({
      coreTable: expect.anything(),
      courseId: course.courseId,
      actor: { id: INSTRUCTOR_SUB, name: 'Ada Lovelace', role: 'instructor' },
    });
    expect(result).toMatchObject({
      courseId: course.courseId,
      modules: [],
      review: { state: 'draft', required: false },
    });
  });

  it('throws CONFLICT when concurrent writers keep winning the course', async () => {
    withdrawFromReview.mockRejectedValue(new VersionConflictError());

    await expect(
      callAs().withdrawCourseFromReview(input),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('lets a co-instructor withdraw', async () => {
    withdrawFromReview.mockResolvedValue({ outcome: 'ok', course });
    courseInstructorGet.mockReturnValue({
      go: vi.fn().mockResolvedValue({
        data: { courseId: course.courseId, instructorId: 'co-instructor' },
      }),
    });

    await callAs(['instructor'], 'co-instructor').withdrawCourseFromReview(
      input,
    );

    expect(withdrawFromReview).toHaveBeenCalledWith(
      expect.objectContaining({
        actor: expect.objectContaining({ id: 'co-instructor' }),
      }),
    );
  });

  it('falls back to the identity in the token when the user has no name', async () => {
    withdrawFromReview.mockResolvedValue({ outcome: 'ok', course });
    userGet.mockReturnValue({ go: vi.fn().mockResolvedValue({ data: null }) });

    await callAs().withdrawCourseFromReview(input);

    expect(withdrawFromReview).toHaveBeenCalledWith(
      expect.objectContaining({
        actor: expect.objectContaining({ name: INSTRUCTOR_SUB }),
      }),
    );
  });

  it.each([['wrong_state'], ['already_decided']] as const)(
    'refuses %s with CONFLICT',
    async (outcome) => {
      withdrawFromReview.mockResolvedValue({ outcome });

      await expect(
        callAs().withdrawCourseFromReview(input),
      ).rejects.toMatchObject({
        code: 'CONFLICT',
        message: 'The course is no longer waiting for review',
      });
    },
  );

  it('is NOT_FOUND for an unknown course', async () => {
    withdrawFromReview.mockResolvedValue({ outcome: 'not_found' });

    await expect(
      callAs().withdrawCourseFromReview(input),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('refuses a caller who is not an instructor, or who does not teach the course', async () => {
    await expect(
      callAs(['student']).withdrawCourseFromReview(input),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    courseInstructorGet.mockReturnValue({
      go: vi.fn().mockResolvedValue({ data: undefined }),
    });
    await expect(
      callAs().withdrawCourseFromReview(input),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(withdrawFromReview).not.toHaveBeenCalled();
  });
});

describe('courseReviewHistory', () => {
  const event = (eventId: string, type: string, extra = {}) => ({
    courseId: course.courseId,
    eventId,
    type,
    occurredAt: `2024-02-0${eventId}T00:00:00.000Z`,
    actorId: 'admin-1',
    actorName: 'Grace Hopper',
    actorRole: 'admin',
    ...extra,
  });

  it('lists the events newest first, with names and no actor IDs', async () => {
    courseReviewEventQueryPrimary.mockReturnValue({
      go: vi.fn().mockResolvedValue({
        data: [
          event('3', 'submitted', {
            actorName: 'Ada Lovelace',
            actorRole: 'instructor',
          }),
          event('2', 'changes_requested', { message: 'Add a lesson' }),
          event('1', 'submitted', {
            actorName: 'Ada Lovelace',
            actorRole: 'instructor',
          }),
        ],
      }),
    });

    const result = await callAs().courseReviewHistory(input);

    expect(courseReviewEventQueryPrimary).toHaveBeenCalledWith({
      courseId: course.courseId,
    });
    expect(
      courseReviewEventQueryPrimary.mock.results[0]?.value.go,
    ).toHaveBeenCalledWith({ pages: 'all', order: 'desc' });
    expect(result.history.map(({ eventId }) => eventId)).toEqual([
      '3',
      '2',
      '1',
    ]);
    expect(result.history[1]).toEqual({
      eventId: '2',
      type: 'changes_requested',
      occurredAt: '2024-02-02T00:00:00.000Z',
      actorName: 'Grace Hopper',
      actorRole: 'admin',
      message: 'Add a lesson',
    });
    expect(JSON.stringify(result)).not.toContain('admin-1');
  });

  it('is empty for a course with no events', async () => {
    expect(await callAs().courseReviewHistory(input)).toEqual({ history: [] });
  });

  it('refuses a caller who does not teach the course', async () => {
    courseInstructorGet.mockReturnValue({
      go: vi.fn().mockResolvedValue({ data: undefined }),
    });
    await expect(callAs().courseReviewHistory(input)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });
});
