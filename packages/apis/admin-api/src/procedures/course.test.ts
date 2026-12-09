/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { callerFor } from '@discava/common-server-utils/trpc-testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../init.js';
import {
  approve,
  getCourse,
  listCourses,
  queueSummary,
  requestChanges,
  restore,
  takeDown,
} from './course.js';

const {
  approveCourse,
  requestCourseChanges,
  takeDownCourse,
  restoreTakenDownCourse,
  courseGet,
  courseQueryByStatus,
  courseInstructorQueryPrimary,
  instructorProfileGet,
  userGet,
  queueQueryPrimary,
  eventQueryPrimary,
  curriculumGo,
  byStatusWhere,
} = vi.hoisted(() => ({
  approveCourse: vi.fn(),
  requestCourseChanges: vi.fn(),
  takeDownCourse: vi.fn(),
  restoreTakenDownCourse: vi.fn(),
  courseGet: vi.fn(),
  courseQueryByStatus: vi.fn(),
  courseInstructorQueryPrimary: vi.fn(),
  instructorProfileGet: vi.fn(),
  userGet: vi.fn(),
  queueQueryPrimary: vi.fn(),
  eventQueryPrimary: vi.fn(),
  curriculumGo: vi.fn(),
  byStatusWhere: vi.fn(),
}));

vi.mock('@discava/core-table', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@discava/core-table')>()),
  approveCourse,
  requestCourseChanges,
  takeDownCourse,
  restoreTakenDownCourse,
  createCoreTableService: vi.fn(async () => ({
    entities: {
      course: { get: courseGet, query: { byStatus: courseQueryByStatus } },
      courseInstructor: { query: { primary: courseInstructorQueryPrimary } },
      instructorProfile: { get: instructorProfileGet },
      user: { get: userGet },
      courseReviewQueueEntry: { query: { primary: queueQueryPrimary } },
      courseReviewEvent: { query: { primary: eventQueryPrimary } },
    },
    collections: { curriculum: () => ({ go: curriculumGo }) },
  })),
}));

const router = t.router({
  list: listCourses,
  get: getCourse,
  queueSummary,
  approve,
  requestChanges,
  takeDown,
  restore,
});

const callAs = (groups: string[] | null = ['admin'], sub = 'admin-1') =>
  callerFor(router, groups ? { sub, groups } : {});

const ID_1 = '0197c0a0-0000-7000-8000-000000000001';
const ID_2 = '0197c0a0-0000-7000-8000-000000000002';

const SEEN = '2026-11-12T00:00:00.000Z';

const aStoredCourse = (overrides: Record<string, unknown> = {}) => ({
  courseId: ID_1,
  title: 'Course 1',
  description: 'About it',
  status: 'draft',
  priceAmount: 1500,
  priceCurrency: 'usd',
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-02T00:00:00.000Z',
  ...overrides,
});

const resolves = (data: unknown, cursor: string | null = null) => ({
  go: vi.fn().mockResolvedValue({ data, cursor }),
});

// What `where` receives, so a test can read the filter it built.
const attrs = {
  submittedForReviewAt: 'SUBMITTED',
  takedown: 'TAKEDOWN',
};
const ops = {
  exists: (a: string) => `exists(${a})`,
  notExists: (a: string) => `notExists(${a})`,
};

const byStatusPage = (data: unknown, cursor: string | null = null) => {
  const go = vi.fn().mockResolvedValue({ data, cursor });
  courseQueryByStatus.mockReturnValue({
    where: (cb: (a: unknown, o: unknown) => string) => {
      byStatusWhere(cb(attrs, ops));
      return { go };
    },
  });
  return go;
};

beforeEach(() => {
  vi.resetAllMocks();
  courseInstructorQueryPrimary.mockImplementation(
    ({ courseId }: { courseId: string }) =>
      resolves([
        {
          courseId,
          instructorId: 'teacher-1',
          createdAt: '2026-11-01T00:00:00.000Z',
        },
      ]),
  );
  instructorProfileGet.mockReturnValue({
    go: vi.fn().mockResolvedValue({
      data: [{ instructorId: 'teacher-1', displayName: 'Tess Teacher' }],
      unprocessed: [],
    }),
  });
  eventQueryPrimary.mockReturnValue(resolves([]));
  curriculumGo.mockResolvedValue({
    data: { module: [], lesson: [], contentItem: [] },
  });
});

describe('course.list', () => {
  it('reads the waiting courses from the queue, oldest first, and pages', async () => {
    const go = vi.fn().mockResolvedValue({
      data: [
        { courseId: ID_1, submittedAt: '2026-11-10T00:00:00.000Z' },
        { courseId: ID_2, submittedAt: '2026-11-11T00:00:00.000Z' },
      ],
      cursor: 'next-page',
    });
    queueQueryPrimary.mockReturnValue({ go });
    courseGet.mockReturnValue({
      go: vi.fn().mockResolvedValue({
        // Returned out of order: the queue's order wins.
        data: [
          aStoredCourse({
            courseId: ID_2,
            title: 'Second',
            submittedForReviewAt: '2026-11-11T00:00:00.000Z',
          }),
          aStoredCourse({
            courseId: ID_1,
            submittedForReviewAt: '2026-11-10T00:00:00.000Z',
            status: 'archived',
            takedown: { at: 'x', byName: 'a', reason: 'r' },
          }),
        ],
        unprocessed: [],
      }),
    });

    const result = await callAs().list({
      state: 'in_review',
      cursor: 'prev',
      limit: 2,
    });

    expect(queueQueryPrimary).toHaveBeenCalledWith({});
    expect(go).toHaveBeenCalledWith({ cursor: 'prev', limit: 2 });
    expect(result.cursor).toBe('next-page');
    expect(result.items.map(({ courseId }) => courseId)).toEqual([ID_1, ID_2]);
    expect(result.items[0]).toEqual({
      courseId: ID_1,
      title: 'Course 1',
      state: 'in_review',
      takenDown: true,
      instructorNames: ['Tess Teacher'],
      priceAmount: 1500,
      currency: 'usd',
      submittedAt: '2026-11-10T00:00:00.000Z',
      updatedAt: '2026-11-02T00:00:00.000Z',
      changedAfterSubmission: false,
    });
    expect(result.items[1]?.takenDown).toBe(false);
  });

  it.each([
    ['module', { module: [{ updatedAt: '2026-11-15T00:00:00.000Z' }] }],
    ['lesson', { lesson: [{ updatedAt: '2026-11-15T00:00:00.000Z' }] }],
    [
      'content item',
      { contentItem: [{ updatedAt: '2026-11-15T00:00:00.000Z' }] },
    ],
  ])(
    'reports a %s edited after submission as the last change',
    async (_kind, curriculum) => {
      queueQueryPrimary.mockReturnValue(
        resolves([{ courseId: ID_1, submittedAt: '2026-11-10T00:00:00.000Z' }]),
      );
      courseGet.mockReturnValue({
        go: vi.fn().mockResolvedValue({
          data: [
            aStoredCourse({ submittedForReviewAt: '2026-11-10T00:00:00.000Z' }),
          ],
          unprocessed: [],
        }),
      });
      curriculumGo.mockResolvedValue({
        data: { module: [], lesson: [], contentItem: [], ...curriculum },
      });

      const { items } = await callAs().list({ state: 'in_review' });

      expect(items[0]?.updatedAt).toBe('2026-11-15T00:00:00.000Z');
      expect(items[0]?.changedAfterSubmission).toBe(true);
    },
  );

  it('does not read the curriculum of courses outside the queue', async () => {
    byStatusPage([aStoredCourse({ status: 'published' })]);
    const { items } = await callAs().list({ state: 'published' });
    expect(curriculumGo).not.toHaveBeenCalled();
    expect(items[0]?.changedAfterSubmission).toBeUndefined();
  });

  it('returns a null cursor on the last page', async () => {
    queueQueryPrimary.mockReturnValue(resolves([]));
    expect(await callAs().list({ state: 'in_review' })).toEqual({
      items: [],
      cursor: null,
    });
  });

  it('defaults to 20 and refuses a limit outside 1 to 50', async () => {
    const go = byStatusPage([]);
    await callAs().list({ state: 'published' });
    expect(go).toHaveBeenCalledWith(expect.objectContaining({ limit: 20 }));
    await expect(
      callAs().list({ state: 'published', limit: 51 }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      callAs().list({ state: 'published', limit: 0 }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it.each([
    ['published', 'published', 'notExists(SUBMITTED)'],
    ['draft', 'draft', 'notExists(SUBMITTED)'],
    ['archived', 'archived', 'notExists(SUBMITTED) AND notExists(TAKEDOWN)'],
    ['taken_down', 'archived', 'notExists(SUBMITTED) AND exists(TAKEDOWN)'],
  ] as const)(
    'lists %s newest first from the %s status',
    async (state, status, filter) => {
      const go = byStatusPage([aStoredCourse({ status })], 'more');

      const result = await callAs().list({
        state,
        cursor: 'c1',
        limit: 1,
      });

      expect(courseQueryByStatus).toHaveBeenCalledWith({ status });
      expect(byStatusWhere).toHaveBeenCalledWith(filter);
      expect(go).toHaveBeenCalledWith({
        cursor: 'c1',
        limit: 1,
        order: 'desc',
      });
      expect(result.cursor).toBe('more');
      expect(result.items).toHaveLength(1);
      expect(result.items[0]?.state).toBe(state);
      expect(result.items[0]?.submittedAt).toBeUndefined();
    },
  );

  it('fills the page when drafts waiting for review come first', async () => {
    // DynamoDB's Limit counts items before the filter, so the first read can
    // come back empty with a cursor while more drafts follow.
    const go = vi
      .fn()
      .mockResolvedValueOnce({ data: [], cursor: 'c1' })
      .mockResolvedValueOnce({
        data: [aStoredCourse({ courseId: ID_1 })],
        cursor: 'c2',
      })
      .mockResolvedValueOnce({
        data: [aStoredCourse({ courseId: ID_2 })],
        cursor: 'c3',
      });
    courseQueryByStatus.mockReturnValue({ where: () => ({ go }) });

    const result = await callAs().list({ state: 'draft', limit: 2 });

    expect(go.mock.calls.map(([options]) => options)).toEqual([
      { cursor: undefined, limit: 2, order: 'desc' },
      { cursor: 'c1', limit: 2, order: 'desc' },
      { cursor: 'c2', limit: 1, order: 'desc' },
    ]);
    expect(result.items.map(({ courseId }) => courseId)).toEqual([ID_1, ID_2]);
    expect(result.cursor).toBe('c3');
  });

  it('ends the page at the end of the index', async () => {
    const go = vi
      .fn()
      .mockResolvedValueOnce({ data: [], cursor: 'c1' })
      .mockResolvedValueOnce({ data: [aStoredCourse()], cursor: null });
    courseQueryByStatus.mockReturnValue({ where: () => ({ go }) });

    const result = await callAs().list({ state: 'draft', limit: 5 });

    expect(result.items).toHaveLength(1);
    expect(result.cursor).toBeNull();
  });

  it('keeps the drafts whose title contains the text, ignoring case, and reads on to fill the page', async () => {
    const go = vi
      .fn()
      .mockResolvedValueOnce({
        data: [
          aStoredCourse({ courseId: ID_1, title: 'Cooking' }),
          aStoredCourse({ courseId: ID_2, title: 'Intro to PHYSICS' }),
        ],
        cursor: 'c1',
      })
      .mockResolvedValueOnce({
        data: [aStoredCourse({ courseId: ID_1, title: 'Physics II' })],
        cursor: null,
      });
    courseQueryByStatus.mockReturnValue({ where: () => ({ go }) });

    const result = await callAs().list({
      state: 'draft',
      title: '  physics ',
      limit: 5,
    });

    expect(result.items.map(({ title }) => title)).toEqual([
      'Intro to PHYSICS',
      'Physics II',
    ]);
    expect(result.cursor).toBeNull();
  });

  it('searches the queue by title', async () => {
    queueQueryPrimary.mockReturnValue(
      resolves([
        { courseId: ID_1, submittedAt: '2026-11-10T00:00:00.000Z' },
        { courseId: ID_2, submittedAt: '2026-11-11T00:00:00.000Z' },
      ]),
    );
    courseGet.mockReturnValue({
      go: vi.fn().mockResolvedValue({
        data: [
          aStoredCourse({
            courseId: ID_1,
            title: 'Cooking',
            submittedForReviewAt: '2026-11-10T00:00:00.000Z',
          }),
          aStoredCourse({
            courseId: ID_2,
            title: 'Physics',
            submittedForReviewAt: '2026-11-11T00:00:00.000Z',
          }),
        ],
        unprocessed: [],
      }),
    });

    const { items } = await callAs().list({
      state: 'in_review',
      title: 'phys',
    });

    expect(items.map(({ courseId }) => courseId)).toEqual([ID_2]);
  });

  it('refuses a blank or over-long title', async () => {
    await expect(
      callAs().list({ state: 'draft', title: '   ' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      callAs().list({ state: 'draft', title: 'x'.repeat(201) }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('marks a taken-down course', async () => {
    byStatusPage([
      aStoredCourse({
        status: 'archived',
        takedown: { at: 'x', byName: 'a', reason: 'r' },
      }),
    ]);
    const { items } = await callAs().list({ state: 'taken_down' });
    expect(items[0]?.takenDown).toBe(true);
  });

  it('omits a course with no instructor profile from its names', async () => {
    byStatusPage([aStoredCourse({ status: 'published' })]);
    instructorProfileGet.mockReturnValue({
      go: vi.fn().mockResolvedValue({ data: [], unprocessed: [] }),
    });
    const { items } = await callAs().list({ state: 'published' });
    expect(items[0]?.instructorNames).toEqual([]);
  });

  it.each([
    ['queue', 'in_review'],
    ['status index', 'published'],
  ] as const)(
    'refuses a malformed cursor on the %s as BAD_REQUEST',
    async (_, state) => {
      const failing = {
        go: vi.fn().mockRejectedValue(
          Object.assign(new Error('Unknown error'), {
            isElectroError: true,
            cause: new Error('Unable to parse cursor'),
          }),
        ),
      };
      queueQueryPrimary.mockReturnValue(failing);
      courseQueryByStatus.mockReturnValue({ where: () => failing });

      await expect(
        callAs().list({ state, cursor: 'garbage' }),
      ).rejects.toMatchObject({
        code: 'BAD_REQUEST',
        message: 'Invalid cursor',
      });
    },
  );

  it('does not hide a failure when no cursor was given', async () => {
    queueQueryPrimary.mockReturnValue({
      go: vi.fn().mockRejectedValue(new Error('boom')),
    });
    await expect(callAs().list({ state: 'in_review' })).rejects.toMatchObject({
      code: 'INTERNAL_SERVER_ERROR',
    });
  });

  it('refuses an empty cursor', async () => {
    await expect(
      callAs().list({ state: 'draft', cursor: '' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});

describe('course.queueSummary', () => {
  it('counts the queue and gives the oldest submission', async () => {
    queueQueryPrimary.mockReturnValue(
      resolves([
        { courseId: ID_1, submittedAt: '2026-11-10T00:00:00.000Z' },
        { courseId: ID_2, submittedAt: '2026-11-11T00:00:00.000Z' },
      ]),
    );
    expect(await callAs().queueSummary()).toEqual({
      waiting: 2,
      oldestSubmittedAt: '2026-11-10T00:00:00.000Z',
    });
  });

  it('is zero and null for an empty queue', async () => {
    queueQueryPrimary.mockReturnValue(resolves([]));
    expect(await callAs().queueSummary()).toEqual({
      waiting: 0,
      oldestSubmittedAt: null,
    });
  });
});

describe('course.get', () => {
  const events = [
    {
      eventId: 'e2',
      type: 'taken_down',
      occurredAt: '2026-11-20T00:00:00.000Z',
      actorId: 'admin-9',
      actorName: 'Ada Admin',
      actorRole: 'admin',
      message: 'Plagiarised',
    },
    {
      eventId: 'e1',
      type: 'published',
      occurredAt: '2026-11-05T00:00:00.000Z',
      actorId: 'system',
      actorName: 'System',
      actorRole: 'system',
    },
  ];

  it('gives the summary, visible counts, history and takedown', async () => {
    courseGet.mockReturnValue(
      resolves(
        aStoredCourse({
          status: 'archived',
          takedown: {
            at: '2026-11-20T00:00:00.000Z',
            byUserId: 'admin-9',
            byName: 'Ada Admin',
            reason: 'Plagiarised',
            priorStatus: 'published',
          },
        }),
      ),
    );
    eventQueryPrimary.mockReturnValue(resolves(events));
    curriculumGo.mockResolvedValue({
      data: {
        module: [
          { moduleId: 'm1', visibility: 'visible' },
          { moduleId: 'm2', visibility: 'hidden' },
        ],
        lesson: [
          { moduleId: 'm1', lessonId: 'l1', visibility: 'visible' },
          { moduleId: 'm2', lessonId: 'l2', visibility: 'visible' },
        ],
        contentItem: [
          {
            moduleId: 'm1',
            lessonId: 'l1',
            contentItemId: 'c1',
            visibility: 'visible',
          },
          {
            moduleId: 'm1',
            lessonId: 'l1',
            contentItemId: 'c2',
            visibility: 'hidden',
          },
          {
            moduleId: 'm2',
            lessonId: 'l2',
            contentItemId: 'c3',
            visibility: 'visible',
          },
        ],
      },
    });

    const result = await callAs().get({ courseId: ID_1 });

    expect(eventQueryPrimary).toHaveBeenCalledWith({ courseId: ID_1 });
    expect(result).toEqual({
      courseId: ID_1,
      title: 'Course 1',
      state: 'taken_down',
      takenDown: true,
      instructorNames: ['Tess Teacher'],
      priceAmount: 1500,
      currency: 'usd',
      updatedAt: '2026-11-02T00:00:00.000Z',
      description: 'About it',
      moduleCount: 1,
      lessonCount: 1,
      itemCount: 1,
      takedown: {
        at: '2026-11-20T00:00:00.000Z',
        byName: 'Ada Admin',
        reason: 'Plagiarised',
      },
      history: [
        {
          eventId: 'e2',
          type: 'taken_down',
          occurredAt: '2026-11-20T00:00:00.000Z',
          actorName: 'Ada Admin',
          actorRole: 'admin',
          message: 'Plagiarised',
        },
        {
          eventId: 'e1',
          type: 'published',
          occurredAt: '2026-11-05T00:00:00.000Z',
          actorName: 'System',
          actorRole: 'system',
        },
      ],
      wasPublished: false,
      teachesCourse: false,
    });
  });

  it('reads the history newest first and in full', async () => {
    courseGet.mockReturnValue(resolves(aStoredCourse()));
    const go = vi.fn().mockResolvedValue({ data: [] });
    eventQueryPrimary.mockReturnValue({ go });
    await callAs().get({ courseId: ID_1 });
    expect(go).toHaveBeenCalledWith({ pages: 'all', order: 'desc' });
  });

  it('says whether the course was ever published', async () => {
    courseGet.mockReturnValue(resolves(aStoredCourse({ status: 'archived' })));
    expect((await callAs().get({ courseId: ID_1 })).wasPublished).toBe(false);
    courseGet.mockReturnValue(
      resolves(
        aStoredCourse({
          status: 'archived',
          publishedAt: '2026-11-05T00:00:00.000Z',
        }),
      ),
    );
    expect((await callAs().get({ courseId: ID_1 })).wasPublished).toBe(true);
  });

  it('says whether the caller teaches the course', async () => {
    courseGet.mockReturnValue(resolves(aStoredCourse()));
    expect(
      (await callAs(['admin'], 'teacher-1').get({ courseId: ID_1 }))
        .teachesCourse,
    ).toBe(true);
    expect(
      (await callAs(['admin'], 'admin-1').get({ courseId: ID_1 }))
        .teachesCourse,
    ).toBe(false);
  });

  it('shows the waiting course with its submission time', async () => {
    courseGet.mockReturnValue(
      resolves(
        aStoredCourse({ submittedForReviewAt: '2026-11-10T00:00:00.000Z' }),
      ),
    );
    const result = await callAs().get({ courseId: ID_1 });
    expect(result.state).toBe('in_review');
    expect(result.submittedAt).toBe('2026-11-10T00:00:00.000Z');
    expect(result.takenDown).toBe(false);
  });

  it('shows a content edit after submission as the last change', async () => {
    courseGet.mockReturnValue(
      resolves(
        aStoredCourse({ submittedForReviewAt: '2026-11-10T00:00:00.000Z' }),
      ),
    );
    curriculumGo.mockResolvedValue({
      data: {
        module: [{ updatedAt: '2026-11-09T00:00:00.000Z' }],
        lesson: [{ updatedAt: '2026-11-12T00:00:00.000Z' }],
        contentItem: [{ updatedAt: '2026-11-11T00:00:00.000Z' }],
      },
    });
    const result = await callAs().get({ courseId: ID_1 });
    expect(result.updatedAt).toBe('2026-11-12T00:00:00.000Z');
    expect(result.changedAfterSubmission).toBe(true);
  });

  it('shows a preview video change after submission as the last change', async () => {
    courseGet.mockReturnValue(
      resolves(
        aStoredCourse({
          submittedForReviewAt: '2026-11-10T00:00:00.000Z',
          previewChangedAt: '2026-11-13T00:00:00.000Z',
          updatedAt: '2026-11-13T00:00:00.000Z',
        }),
      ),
    );
    const result = await callAs().get({ courseId: ID_1 });
    expect(result.updatedAt).toBe('2026-11-13T00:00:00.000Z');
    expect(result.changedAfterSubmission).toBe(true);
  });

  it('does not mark a course withdrawn and submitted again', async () => {
    courseGet.mockReturnValue(
      resolves(
        aStoredCourse({
          submittedForReviewAt: '2026-11-10T00:00:00.000Z',
          updatedAt: '2026-11-10T00:00:00.000Z',
        }),
      ),
    );
    const result = await callAs().get({ courseId: ID_1 });
    expect(result.changedAfterSubmission).toBe(false);
  });

  it('does not mark a waiting course whose content is unchanged', async () => {
    courseGet.mockReturnValue(
      resolves(
        aStoredCourse({ submittedForReviewAt: '2026-11-10T00:00:00.000Z' }),
      ),
    );
    curriculumGo.mockResolvedValue({
      data: {
        module: [{ updatedAt: '2026-11-09T00:00:00.000Z' }],
        lesson: [],
        contentItem: [],
      },
    });
    const result = await callAs().get({ courseId: ID_1 });
    expect(result.changedAfterSubmission).toBe(false);
  });

  it('is NOT_FOUND for an unknown course and BAD_REQUEST for a bad ID', async () => {
    courseGet.mockReturnValue(resolves(null));
    await expect(callAs().get({ courseId: ID_1 })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      callAs().get({ courseId: 'not-a-uuid' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});

describe('course.approve', () => {
  beforeEach(() => {
    userGet.mockReturnValue(resolves(null));
    courseGet.mockReturnValue(
      resolves(
        aStoredCourse({
          status: 'published',
          publishedAt: '2026-11-12T00:00:00.000Z',
        }),
      ),
    );
  });

  it('approves as the calling admin, by their name, and returns the course', async () => {
    approveCourse.mockResolvedValue({ outcome: 'ok', course: {} });
    userGet.mockReturnValue(
      resolves({ userId: 'admin-1', givenName: 'Ada', familyName: 'Admin' }),
    );

    const result = await callAs().approve({
      courseId: ID_1,
      reviewedUpTo: SEEN,
    });

    expect(userGet).toHaveBeenCalledWith({ userId: 'admin-1' });
    expect(approveCourse).toHaveBeenCalledWith(
      expect.objectContaining({
        courseId: ID_1,
        actor: { id: 'admin-1', name: 'Ada Admin', role: 'admin' },
      }),
    );
    expect(result.state).toBe('published');
    expect(result.courseId).toBe(ID_1);
  });

  it('names the admin by their ID when they have no user record', async () => {
    approveCourse.mockResolvedValue({ outcome: 'ok', course: {} });
    userGet.mockReturnValue(resolves(null));

    await callAs().approve({ courseId: ID_1, reviewedUpTo: SEEN });

    expect(approveCourse).toHaveBeenCalledWith(
      expect.objectContaining({
        actor: { id: 'admin-1', name: 'admin-1', role: 'admin' },
      }),
    );
  });

  it.each([
    ['not_found', 'NOT_FOUND', undefined],
    ['teaches_course', 'FORBIDDEN', "You can't review a course you teach"],
    ['wrong_state', 'CONFLICT', 'The course is no longer waiting for review'],
    [
      'already_decided',
      'CONFLICT',
      'The course is no longer waiting for review',
    ],
    [
      'no_visible_content',
      'PRECONDITION_FAILED',
      'Add at least one visible content item before publishing the course',
    ],
    ['content_changed', 'CONFLICT', undefined],
  ] as const)('refuses %s as %s', async (outcome, code, message) => {
    approveCourse.mockResolvedValue({ outcome });
    await expect(
      callAs().approve({ courseId: ID_1, reviewedUpTo: SEEN }),
    ).rejects.toMatchObject({
      code,
      ...(message && { message }),
    });
  });

  describe('when the course changed after the administrator opened it', () => {
    beforeEach(() => {
      courseGet.mockReturnValue(
        resolves(
          aStoredCourse({
            status: 'draft',
            submittedForReviewAt: '2026-11-10T00:00:00.000Z',
          }),
        ),
      );
      approveCourse.mockResolvedValue({ outcome: 'ok', course: {} });
    });

    it('refuses, naming what changed, and does not approve', async () => {
      curriculumGo.mockResolvedValue({
        data: {
          module: [],
          lesson: [{ title: 'Intro', updatedAt: '2026-11-15T00:00:00.000Z' }],
          contentItem: [
            { title: 'Old', updatedAt: '2026-11-01T00:00:00.000Z' },
          ],
        },
      });

      await expect(
        callAs().approve({ courseId: ID_1, reviewedUpTo: SEEN }),
      ).rejects.toMatchObject({
        code: 'CONFLICT',
        message: expect.stringContaining('"Intro"'),
      });
      expect(approveCourse).not.toHaveBeenCalled();
    });

    it('refuses, naming the preview video, when it changed after', async () => {
      courseGet.mockReturnValue(
        resolves(
          aStoredCourse({
            status: 'draft',
            submittedForReviewAt: '2026-11-10T00:00:00.000Z',
            previewChangedAt: '2026-11-15T00:00:00.000Z',
            updatedAt: '2026-11-15T00:00:00.000Z',
          }),
        ),
      );

      await expect(
        callAs().approve({ courseId: ID_1, reviewedUpTo: SEEN }),
      ).rejects.toMatchObject({
        code: 'CONFLICT',
        message: expect.stringContaining('the preview video'),
      });
      expect(approveCourse).not.toHaveBeenCalled();
    });

    it('names the submission, not the details, after a withdraw and resubmit', async () => {
      courseGet.mockReturnValue(
        resolves(
          aStoredCourse({
            status: 'draft',
            submittedForReviewAt: '2026-11-15T00:00:00.000Z',
            updatedAt: '2026-11-15T00:00:00.000Z',
          }),
        ),
      );

      await expect(
        callAs().approve({ courseId: ID_1, reviewedUpTo: SEEN }),
      ).rejects.toMatchObject({
        code: 'CONFLICT',
        message: expect.stringContaining('withdrawn and sent again'),
      });
    });

    it('approves when nothing changed after it', async () => {
      await callAs().approve({ courseId: ID_1, reviewedUpTo: SEEN });
      expect(approveCourse).toHaveBeenCalled();
    });
  });

  it('refuses a bad course ID', async () => {
    await expect(callAs().approve({ courseId: 'x' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    expect(approveCourse).not.toHaveBeenCalled();
  });
});

describe('course.requestChanges', () => {
  beforeEach(() => {
    userGet.mockReturnValue(
      resolves({ userId: 'admin-1', givenName: 'Ada', familyName: 'Admin' }),
    );
    courseGet.mockReturnValue(resolves(aStoredCourse()));
  });

  it('sends the trimmed feedback as the calling admin and returns the course', async () => {
    requestCourseChanges.mockResolvedValue({ outcome: 'ok', course: {} });

    const result = await callAs().requestChanges({
      courseId: ID_1,
      feedback: '  Add a lesson on testing.  ',
    });

    expect(requestCourseChanges).toHaveBeenCalledWith(
      expect.objectContaining({
        courseId: ID_1,
        message: 'Add a lesson on testing.',
        actor: { id: 'admin-1', name: 'Ada Admin', role: 'admin' },
      }),
    );
    expect(result.state).toBe('draft');
    expect(result.courseId).toBe(ID_1);
  });

  it('requires feedback of 1 to 5,000 characters', async () => {
    requestCourseChanges.mockResolvedValue({ outcome: 'ok', course: {} });
    for (const feedback of ['', '   ', 'x'.repeat(5001)]) {
      await expect(
        callAs().requestChanges({ courseId: ID_1, feedback }),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    }
    expect(requestCourseChanges).not.toHaveBeenCalled();

    await callAs().requestChanges({
      courseId: ID_1,
      feedback: 'x'.repeat(5000),
    });
    expect(requestCourseChanges).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['not_found', 'NOT_FOUND', undefined],
    ['teaches_course', 'FORBIDDEN', "You can't review a course you teach"],
    ['wrong_state', 'CONFLICT', 'The course is no longer waiting for review'],
    [
      'already_decided',
      'CONFLICT',
      'The course is no longer waiting for review',
    ],
  ] as const)('refuses %s as %s', async (outcome, code, message) => {
    requestCourseChanges.mockResolvedValue({ outcome });
    await expect(
      callAs().requestChanges({ courseId: ID_1, feedback: 'Fix it' }),
    ).rejects.toMatchObject({ code, ...(message && { message }) });
  });
});

describe('course.takeDown', () => {
  beforeEach(() => {
    userGet.mockReturnValue(
      resolves({ userId: 'admin-1', givenName: 'Ada', familyName: 'Admin' }),
    );
    courseGet.mockReturnValue(resolves(aStoredCourse({ status: 'published' })));
  });

  it('takes the course down as the calling admin with the trimmed reason', async () => {
    takeDownCourse.mockResolvedValue({ outcome: 'ok', course: {} });

    const result = await callAs().takeDown({
      courseId: ID_1,
      reason: '  Plagiarised material.  ',
    });

    expect(takeDownCourse).toHaveBeenCalledWith(
      expect.objectContaining({
        courseId: ID_1,
        message: 'Plagiarised material.',
        actor: { id: 'admin-1', name: 'Ada Admin', role: 'admin' },
      }),
    );
    expect(result.courseId).toBe(ID_1);
  });

  it('takes down an archived course that was published once', async () => {
    courseGet.mockReturnValue(
      resolves(
        aStoredCourse({
          status: 'archived',
          publishedAt: '2026-11-03T00:00:00.000Z',
        }),
      ),
    );
    takeDownCourse.mockResolvedValue({ outcome: 'ok', course: {} });

    await callAs().takeDown({ courseId: ID_1, reason: 'Reason' });

    expect(takeDownCourse).toHaveBeenCalledTimes(1);
  });

  it('requires a reason of 1 to 5,000 characters', async () => {
    takeDownCourse.mockResolvedValue({ outcome: 'ok', course: {} });
    for (const reason of ['', '   ', 'x'.repeat(5001)]) {
      await expect(
        callAs().takeDown({ courseId: ID_1, reason }),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    }
    expect(takeDownCourse).not.toHaveBeenCalled();
  });

  it('refuses an archived course that was never published', async () => {
    courseGet.mockReturnValue(resolves(aStoredCourse({ status: 'archived' })));
    await expect(
      callAs().takeDown({ courseId: ID_1, reason: 'Reason' }),
    ).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
      message: 'Only a course that was published can be taken down',
    });
    expect(takeDownCourse).not.toHaveBeenCalled();
  });

  it.each([
    ['not_found', 'NOT_FOUND', undefined],
    ['teaches_course', 'FORBIDDEN', "You can't review a course you teach"],
    ['wrong_state', 'CONFLICT', 'The course is no longer published'],
    ['already_decided', 'CONFLICT', 'The course is no longer published'],
  ] as const)('refuses %s as %s', async (outcome, code, message) => {
    takeDownCourse.mockResolvedValue({ outcome });
    await expect(
      callAs().takeDown({ courseId: ID_1, reason: 'Reason' }),
    ).rejects.toMatchObject({ code, ...(message && { message }) });
  });
});

describe('course.restore', () => {
  beforeEach(() => {
    userGet.mockReturnValue(
      resolves({ userId: 'admin-1', givenName: 'Ada', familyName: 'Admin' }),
    );
    courseGet.mockReturnValue(resolves(aStoredCourse({ status: 'published' })));
  });

  it('restores as the calling admin and returns the course', async () => {
    restoreTakenDownCourse.mockResolvedValue({ outcome: 'ok', course: {} });

    const result = await callAs().restore({ courseId: ID_1 });

    expect(restoreTakenDownCourse).toHaveBeenCalledWith(
      expect.objectContaining({
        courseId: ID_1,
        actor: { id: 'admin-1', name: 'Ada Admin', role: 'admin' },
      }),
    );
    expect(result.courseId).toBe(ID_1);
  });

  it.each([
    ['not_found', 'NOT_FOUND', undefined],
    ['teaches_course', 'FORBIDDEN', "You can't review a course you teach"],
    ['wrong_state', 'CONFLICT', 'The course is no longer taken down'],
    [
      'no_visible_content',
      'PRECONDITION_FAILED',
      'Add at least one visible content item before publishing the course',
    ],
  ] as const)('refuses %s as %s', async (outcome, code, message) => {
    restoreTakenDownCourse.mockResolvedValue({ outcome });
    await expect(callAs().restore({ courseId: ID_1 })).rejects.toMatchObject({
      code,
      ...(message && { message }),
    });
  });
});

describe('access', () => {
  it.each([
    ['an instructor who is not an admin', ['instructor']],
    ['a user in no group', []],
  ])('refuses %s', async (_, groups) => {
    const caller = callAs(groups);
    await expect(caller.list({ state: 'draft' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(caller.queueSummary()).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(caller.get({ courseId: ID_1 })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(caller.approve({ courseId: ID_1 })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(
      caller.requestChanges({ courseId: ID_1, feedback: 'Fix it' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      caller.takeDown({ courseId: ID_1, reason: 'Reason' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(caller.restore({ courseId: ID_1 })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(approveCourse).not.toHaveBeenCalled();
    expect(requestCourseChanges).not.toHaveBeenCalled();
    expect(takeDownCourse).not.toHaveBeenCalled();
    expect(restoreTakenDownCourse).not.toHaveBeenCalled();
  });

  it('refuses an anonymous caller', async () => {
    await expect(
      callAs(null).approve({ courseId: ID_1 }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });
});
