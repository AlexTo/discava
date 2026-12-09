/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { callerFor } from '@discava/common-server-utils/trpc-testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../init.js';
import { listAdminReviews, listReviewCourses, removeReview } from './review.js';

const {
  courseGet,
  courseQueryByStatus,
  courseRatingGet,
  reviewGet,
  reviewQueryByCourse,
  reviewWrites,
  transactionWrite,
  mockModule,
} = await vi.hoisted(async () => ({
  reviewWrites: vi.fn(),
  ...(await import('@discava/common-server-utils/trpc-testing')).mockCoreTable({
    course: ['get', 'query.byStatus'],
    courseRating: ['get'],
    review: ['get', 'query.byCourse'],
    transaction: ['write'],
  }),
}));

vi.mock('@discava/core-table', async (importActual) =>
  mockModule(await importActual(), { reviewWrites }),
);

const router = t.router({
  courses: listReviewCourses,
  list: listAdminReviews,
  remove: removeReview,
});

const callAs = (groups: string[] | null = ['admin']) =>
  callerFor(router, groups ? { sub: 'admin-1', groups } : {});

const resolves = (data: unknown, cursor: string | null = null) => ({
  go: vi.fn().mockResolvedValue({ data, cursor }),
});

const visible = {
  courseId: 'course-1',
  userId: 'student-1',
  reviewerName: 'Sam L.',
  rating: 4,
  text: 'Clear.',
  status: 'visible',
  version: 3,
  createdAt: '2026-11-17T10:00:00.000Z',
  email: 'sam@example.com',
};
const removed = {
  ...visible,
  status: 'removed',
  removedAt: '2026-11-18T10:00:00.000Z',
  removedBy: 'admin-1',
  removedReason: 'Abusive language',
};

const written = { canceled: false, data: [] };
const cancelled = (...codes: string[]) => ({
  canceled: true,
  data: codes.map((code) => ({ code })),
});

const input = { courseId: 'course-1', reviewerId: 'student-1' };

beforeEach(() => {
  vi.clearAllMocks();
  courseGet.mockReturnValue(
    resolves({
      courseId: 'course-1',
      title: 'Physics',
      status: 'published',
    }),
  );
  reviewWrites.mockReturnValue([]);
});

describe('every procedure', () => {
  it.each([
    ['courses', (c: ReturnType<typeof callAs>) => c.courses({})],
    [
      'list',
      (c: ReturnType<typeof callAs>) => c.list({ courseId: 'course-1' }),
    ],
    [
      'remove',
      (c: ReturnType<typeof callAs>) => c.remove({ ...input, reason: 'Spam' }),
    ],
  ])('%s refuses an instructor or a student', async (_, call) => {
    await expect(call(callAs(['instructor']))).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(call(callAs(['student']))).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(transactionWrite).not.toHaveBeenCalled();
  });

  it('refuses an anonymous caller', async () => {
    await expect(callAs(null).courses({})).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    await expect(
      callAs(null).remove({ ...input, reason: 'Spam' }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });
});

describe('courses', () => {
  it('lists published courses then archived, with rating counts', async () => {
    courseQueryByStatus
      .mockReturnValueOnce(
        resolves([{ courseId: 'c2', title: 'Two', status: 'published' }]),
      )
      .mockReturnValueOnce(
        resolves([{ courseId: 'c1', title: 'One', status: 'archived' }]),
      );
    courseRatingGet.mockReturnValue(
      resolves([{ courseId: 'c2', stars4: 2, stars5: 1 }]),
    );

    const result = await callAs().courses({});

    expect(result).toEqual({
      items: [
        { courseId: 'c2', title: 'Two', status: 'published', ratingCount: 3 },
        { courseId: 'c1', title: 'One', status: 'archived', ratingCount: 0 },
      ],
    });
    expect(courseQueryByStatus).toHaveBeenNthCalledWith(1, {
      status: 'published',
    });
    expect(courseQueryByStatus).toHaveBeenNthCalledWith(2, {
      status: 'archived',
    });
    expect(courseRatingGet).toHaveBeenCalledTimes(1);
  });

  it('keeps the courses whose title contains the text, ignoring case', async () => {
    courseQueryByStatus
      .mockReturnValueOnce(
        resolves([
          { courseId: 'c3', title: 'Quantum PHYSICS' },
          { courseId: 'c2', title: 'Maths' },
        ]),
      )
      .mockReturnValueOnce(
        resolves([{ courseId: 'c1', title: 'Physics 101' }]),
      );
    courseRatingGet.mockReturnValue(resolves([]));

    const result = await callAs().courses({ title: ' physics ' });

    expect(result.items.map(({ courseId }) => courseId)).toEqual(['c3', 'c1']);
  });

  it('reads on past pages with no match until the limit is met', async () => {
    courseQueryByStatus
      .mockReturnValueOnce(resolves([{ courseId: 'c9', title: 'Art' }], 'p2'))
      .mockReturnValueOnce(
        resolves([{ courseId: 'c8', title: 'Physics' }], 'p3'),
      );
    courseRatingGet.mockReturnValue(resolves([]));

    const result = await callAs().courses({ title: 'phys', limit: 1 });

    expect(result.items.map(({ courseId }) => courseId)).toEqual(['c8']);
    expect(result.cursor).toBe('published:p3');
  });

  it('returns a cursor naming the query it stopped in', async () => {
    courseQueryByStatus.mockReturnValueOnce(
      resolves([{ courseId: 'c2', title: 'Two' }], 'next-page'),
    );
    courseRatingGet.mockReturnValue(resolves([]));

    const result = await callAs().courses({ limit: 1 });

    expect(result.cursor).toBe('published:next-page');
    expect(courseQueryByStatus).toHaveBeenCalledTimes(1);
  });

  it('resumes from a cursor in the archived query', async () => {
    courseQueryByStatus.mockReturnValueOnce(resolves([]));
    courseRatingGet.mockReturnValue(resolves([]));

    await callAs().courses({ cursor: 'archived:abc' });

    expect(courseQueryByStatus).toHaveBeenCalledWith({ status: 'archived' });
    expect(courseQueryByStatus).toHaveBeenCalledTimes(1);
  });

  it('refuses a cursor it did not make', async () => {
    await expect(callAs().courses({ cursor: 'draft:x' })).rejects.toMatchObject(
      { code: 'BAD_REQUEST' },
    );
  });
});

describe('list', () => {
  it('names the course the reviews belong to', async () => {
    reviewQueryByCourse.mockReturnValue(resolves([]));

    const result = await callAs().list({ courseId: 'course-1' });

    expect(result.course).toEqual({ title: 'Physics', status: 'published' });
  });

  it('shows removed reviews with their reason, and no email or version', async () => {
    reviewQueryByCourse.mockReturnValue(
      resolves([
        {
          ...visible,
          responseText: 'Thanks',
          responseByName: 'Alice S.',
          responseAt: 'then',
        },
        removed,
      ]),
    );

    const { items } = await callAs().list({ courseId: 'course-1' });

    expect(items[0]).toMatchObject({
      reviewerId: 'student-1',
      status: 'visible',
      response: { text: 'Thanks', byName: 'Alice S.', at: 'then' },
    });
    expect(items[1]).toMatchObject({
      status: 'removed',
      removedAt: '2026-11-18T10:00:00.000Z',
      removedBy: 'admin-1',
      removedReason: 'Abusive language',
    });
    expect(JSON.stringify(items)).not.toContain('sam@example.com');
    expect(items[0]).not.toHaveProperty('version');
  });

  it('is NOT_FOUND for a draft or unknown course', async () => {
    courseGet.mockReturnValue(
      resolves({ courseId: 'course-1', status: 'draft' }),
    );
    await expect(callAs().list({ courseId: 'course-1' })).rejects.toMatchObject(
      { code: 'NOT_FOUND' },
    );

    courseGet.mockReturnValue(resolves(null));
    await expect(callAs().list({ courseId: 'nope' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('remove', () => {
  it('removes a review as the admin, with the trimmed reason', async () => {
    reviewGet
      .mockReturnValueOnce(resolves(visible))
      .mockReturnValueOnce(resolves(removed));
    transactionWrite.mockReturnValue({
      go: vi.fn().mockResolvedValue(written),
    });

    const result = await callAs().remove({ ...input, reason: '  Spam  ' });

    expect(reviewWrites).not.toHaveBeenCalled();
    const build = transactionWrite.mock.calls[0]![0];
    build({});
    expect(reviewWrites).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        action: 'remove',
        courseId: 'course-1',
        userId: 'student-1',
        removedBy: 'admin-1',
        reason: 'Spam',
        existing: { version: 3, rating: 4 },
      }),
    );
    expect(result).toMatchObject({ status: 'removed', removedBy: 'admin-1' });
  });

  it.each(['', '   ', 'x'.repeat(201)])(
    'refuses a reason of %s characters',
    async (reason) => {
      await expect(callAs().remove({ ...input, reason })).rejects.toMatchObject(
        { code: 'BAD_REQUEST' },
      );
      expect(transactionWrite).not.toHaveBeenCalled();
    },
  );

  it('accepts a reason of 200 characters', async () => {
    reviewGet
      .mockReturnValueOnce(resolves(visible))
      .mockReturnValueOnce(resolves(removed));
    transactionWrite.mockReturnValue({
      go: vi.fn().mockResolvedValue(written),
    });

    await expect(
      callAs().remove({ ...input, reason: 'x'.repeat(200) }),
    ).resolves.toBeDefined();
  });

  it('changes nothing when the review is already removed', async () => {
    reviewGet.mockReturnValue(resolves(removed));

    const result = await callAs().remove({ ...input, reason: 'Again' });

    expect(transactionWrite).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      status: 'removed',
      removedReason: 'Abusive language',
    });
  });

  it('is NOT_FOUND for a missing review or a draft course', async () => {
    reviewGet.mockReturnValue(resolves(null));
    await expect(
      callAs().remove({ ...input, reason: 'Spam' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    courseGet.mockReturnValue(
      resolves({ courseId: 'course-1', status: 'draft' }),
    );
    await expect(
      callAs().remove({ ...input, reason: 'Spam' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(transactionWrite).not.toHaveBeenCalled();
  });

  it('reads again and retries once after a stale version', async () => {
    const edited = { ...visible, rating: 2, version: 4 };
    reviewGet
      .mockReturnValueOnce(resolves(visible))
      .mockReturnValueOnce(resolves(edited))
      .mockReturnValueOnce(resolves({ ...edited, ...removed, rating: 2 }));
    transactionWrite
      .mockReturnValueOnce({
        go: vi
          .fn()
          .mockResolvedValue(cancelled('ConditionalCheckFailed', 'None')),
      })
      .mockReturnValueOnce({ go: vi.fn().mockResolvedValue(written) });

    const result = await callAs().remove({ ...input, reason: 'Spam' });

    expect(transactionWrite).toHaveBeenCalledTimes(2);
    transactionWrite.mock.calls[1]![0]({});
    expect(reviewWrites).toHaveBeenLastCalledWith(
      {},
      expect.objectContaining({ existing: { version: 4, rating: 2 } }),
    );
    expect(result).toMatchObject({ status: 'removed', rating: 2 });
  });

  it('returns the review when a racing admin removed it first', async () => {
    reviewGet
      .mockReturnValueOnce(resolves(visible))
      .mockReturnValueOnce(resolves(removed));
    transactionWrite.mockReturnValue({
      go: vi
        .fn()
        .mockResolvedValue(cancelled('ConditionalCheckFailed', 'None')),
    });

    const result = await callAs().remove({ ...input, reason: 'Spam' });

    expect(transactionWrite).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: 'removed' });
  });

  it('gives up with CONFLICT after a second stale version', async () => {
    reviewGet.mockReturnValue(resolves(visible));
    transactionWrite.mockReturnValue({
      go: vi
        .fn()
        .mockResolvedValue(cancelled('ConditionalCheckFailed', 'None')),
    });

    await expect(
      callAs().remove({ ...input, reason: 'Spam' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(transactionWrite).toHaveBeenCalledTimes(2);
  });
});
