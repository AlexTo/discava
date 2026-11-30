/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createFakeCourseService } from '../test-support/course-review-table.js';
import {
  approveCourse,
  COURSE_REVIEW_MESSAGE_MAX,
  type CourseReviewActor,
  courseReviewState,
  publishCourse,
  publishCourseWrites,
  publishFailure,
  recordPublishedEvent,
  requestCourseChanges,
  restoreTakenDownCourse,
  submitCourseForReview,
  takeDownCourse,
  withdrawCourseFromReview,
} from './course-review.js';
import { InvalidRequestError } from './errors.js';

const T0 = '2026-01-01T00:00:00.000Z';
const SUBMITTED = '2026-02-01T00:00:00.000Z';
const NOW = new Date('2026-03-01T00:00:00.000Z');
const FIRST_PUBLISHED = '2026-01-15T00:00:00.000Z';

const instructor: CourseReviewActor = {
  id: 'i1',
  name: 'Ines Instructor',
  role: 'instructor',
};
const admin: CourseReviewActor = { id: 'a1', name: 'Ada Admin', role: 'admin' };

const takedown = (priorStatus: 'published' | 'archived' = 'published') => ({
  at: '2026-02-10T00:00:00.000Z',
  byUserId: 'a2',
  byName: 'Other Admin',
  reason: 'Copied content',
  priorStatus,
});

// A course with one visible module, lesson and content item, two instructors
// and notification state for both.
const setup = (course: Record<string, unknown> = {}) => {
  const fake = createFakeCourseService();
  fake.put('course', {
    courseId: 'c1',
    title: 'Intro',
    status: 'draft',
    updatedAt: T0,
    ...course,
  });
  fake.put('module', {
    courseId: 'c1',
    moduleId: 'm1',
    visibility: 'visible',
  });
  fake.put('lesson', {
    courseId: 'c1',
    moduleId: 'm1',
    lessonId: 'l1',
    visibility: 'visible',
  });
  fake.put('contentItem', {
    courseId: 'c1',
    moduleId: 'm1',
    lessonId: 'l1',
    contentItemId: 'ci1',
    visibility: 'visible',
  });
  for (const instructorId of ['i1', 'i2']) {
    fake.put('courseInstructor', {
      courseId: 'c1',
      instructorId,
      courseUpdatedAt: T0,
    });
    fake.put('notificationState', {
      userId: instructorId,
      unreadCount: 0,
      version: 1,
    });
  }
  if (course.submittedForReviewAt) {
    fake.put('courseReviewQueueEntry', {
      courseId: 'c1',
      submittedAt: course.submittedForReviewAt,
      takenDown: course.takedown !== undefined,
    });
  }
  const call = { coreTable: fake.service, courseId: 'c1', now: NOW };
  const course1 = () => fake.get('course', { courseId: 'c1' })!;
  return { fake, call, course1 };
};

const waiting = { submittedForReviewAt: SUBMITTED };
const waitingTakenDown = {
  status: 'archived',
  publishedAt: FIRST_PUBLISHED,
  takedown: takedown(),
  submittedForReviewAt: SUBMITTED,
};
const takenDown = (priorStatus: 'published' | 'archived' = 'published') => ({
  status: 'archived',
  publishedAt: FIRST_PUBLISHED,
  takedown: takedown(priorStatus),
});

const instructorTimes = (fake: ReturnType<typeof setup>['fake']) =>
  fake.rowsOf('courseInstructor', 'c1').map((r) => r.courseUpdatedAt);

// What every transition must leave alone, whichever way it ends.
const expectRulesKept = (fake: ReturnType<typeof setup>['fake']) => {
  const course = fake.get('course', { courseId: 'c1' })!;
  if (course.status === 'published') {
    expect(course.publishedAt).toBeDefined(); // published-at-set
  }
  if (course.status === 'draft') {
    expect(course.publishedAt).toBeUndefined(); // published-at-set
  }
  // instructor-course-updated-at
  expect(instructorTimes(fake)).toEqual(
    instructorTimes(fake).map(() => course.updatedAt),
  );
  // course-review-queue-matches-course
  expect(
    fake.rowsOf('courseReviewQueueEntry').map((e) => e.submittedAt),
  ).toEqual(course.submittedForReviewAt ? [course.submittedForReviewAt] : []);
};

const events = (fake: ReturnType<typeof setup>['fake']) =>
  fake.rowsOf('courseReviewEvent', 'c1');
const notificationsOf = (fake: ReturnType<typeof setup>['fake']) =>
  fake.rowsOf('notification');

describe('courseReviewState', () => {
  it.each([
    ['a draft', { status: 'draft' }, 'draft'],
    ['waiting for review', { status: 'draft', ...waiting }, 'in_review'],
    ['published', { status: 'published' }, 'published'],
    ['taken down', takenDown(), 'taken_down'],
    ['taken down, resubmitted', waitingTakenDown, 'in_review'],
    ['archived', { status: 'archived' }, 'archived'],
  ] as const)('is %s', (_, course, state) => {
    expect(courseReviewState(course as never)).toBe(state);
  });

  it('keeps the message limit the schemas and portals use', () => {
    expect(COURSE_REVIEW_MESSAGE_MAX).toBe(5000);
  });
});

describe('publishFailure', () => {
  const reasons = (failed: number[], length = 7) =>
    Array.from({ length }, (_, i) => ({
      code: failed.includes(i) ? 'ConditionalCheckFailed' : 'None',
    }));

  it('attributes a failure by exact index, whatever a caller appended', () => {
    expect(publishFailure(reasons([0]))).toBe('course');
    expect(publishFailure(reasons([1]))).toBe('content');
    expect(publishFailure(reasons([2]))).toBe('content');
    expect(publishFailure(reasons([3]))).toBe('content');
    // The caller's own items, after the publish items, are neither.
    expect(publishFailure(reasons([4]))).toBeUndefined();
    expect(publishFailure(reasons([5, 6]))).toBeUndefined();
    expect(publishFailure(reasons([]))).toBeUndefined();
  });
});

describe('publishCourseWrites', () => {
  it('keeps an existing publishedAt and sets one only when missing', () => {
    const { fake } = setup();
    const entities = fake.table.entities();
    const witness = { moduleId: 'm1', lessonId: 'l1', contentItemId: 'ci1' };
    const sets = (publishedAt?: string) => {
      const items = publishCourseWrites({
        entities: entities as never,
        course: { courseId: 'c1', publishedAt },
        expectedStatus: 'archived',
        witness,
        now: NOW.toISOString(),
      });
      expect(items).toHaveLength(4);
      fake.put('course', {
        courseId: 'c1',
        status: 'archived',
        publishedAt,
        updatedAt: T0,
      });
      fake.table.transact(items as never);
      return fake.get('course', { courseId: 'c1' })!.publishedAt;
    };
    expect(sets(FIRST_PUBLISHED)).toBe(FIRST_PUBLISHED);
    expect(sets(undefined)).toBe(NOW.toISOString());
  });
});

describe('publishCourse', () => {
  const direct = (over: Record<string, unknown> = {}) => {
    const s = setup(over);
    return {
      ...s,
      publish: (extra: object = {}) =>
        publishCourse({ ...s.call, actor: instructor, ...extra }),
    };
  };

  it('publishes a draft, setting publishedAt, with a published event', async () => {
    const { fake, publish } = direct();
    const result = await publish();
    expect(result).toMatchObject({
      outcome: 'published',
      course: { status: 'published', publishedAt: NOW.toISOString() },
    });
    expect(events(fake)).toMatchObject([
      {
        type: 'published',
        actorId: 'i1',
        actorName: 'Ines Instructor',
        actorRole: 'instructor',
      },
    ]);
    expectRulesKept(fake);
  });

  it('writes nothing when the course is already published', async () => {
    const { fake, publish } = direct({
      status: 'published',
      publishedAt: FIRST_PUBLISHED,
    });
    expect(await publish()).toMatchObject({ outcome: 'already_published' });
    expect(fake.transactionCount()).toBe(0);
    expect(events(fake)).toEqual([]);
  });

  it('refuses an archived course', async () => {
    const { fake, publish } = direct({ status: 'archived' });
    expect(await publish()).toEqual({ outcome: 'archived' });
    expect(fake.transactionCount()).toBe(0);
  });

  it('refuses a course waiting for review, writing nothing', async () => {
    const { fake, publish } = direct({
      submittedForReviewAt: '2026-03-01T00:00:00.000Z',
    });
    expect(await publish()).toEqual({ outcome: 'in_review' });
    expect(fake.transactionCount()).toBe(0);
  });

  it('reports in_review when a submission lands between the read and the write', async () => {
    const { fake, publish } = direct();
    fake.interfereOnce(() =>
      fake.put('course', {
        courseId: 'c1',
        title: 'Intro',
        status: 'draft',
        submittedForReviewAt: '2026-03-01T00:00:00.000Z',
        updatedAt: T0,
      }),
    );
    expect(await publish()).toEqual({ outcome: 'in_review' });
  });

  it('says not_found for an unknown course', async () => {
    const { fake } = direct();
    expect(
      await publishCourse({
        coreTable: fake.service,
        courseId: 'nope',
        actor: instructor,
      }),
    ).toEqual({ outcome: 'not_found' });
  });

  it('refuses a course with no visible content item', async () => {
    const { fake, publish } = direct();
    fake.put('contentItem', {
      courseId: 'c1',
      moduleId: 'm1',
      lessonId: 'l1',
      contentItemId: 'ci1',
      visibility: 'hidden',
    });
    expect(await publish()).toEqual({ outcome: 'no_visible_content' });
    expect(fake.transactionCount()).toBe(0);
  });

  it.each([
    ['module', () => ({ entity: 'module', row: { moduleId: 'm1' } })],
    [
      'lesson',
      () => ({ entity: 'lesson', row: { moduleId: 'm1', lessonId: 'l1' } }),
    ],
    [
      'content item',
      () => ({
        entity: 'contentItem',
        row: { moduleId: 'm1', lessonId: 'l1', contentItemId: 'ci1' },
      }),
    ],
  ] as const)(
    'reports content_changed when the guarded %s is hidden after the check',
    async (_, pick) => {
      const { fake, publish, course1 } = direct();
      const { entity, row } = pick();
      fake.interfereOnce(() =>
        fake.put(entity as 'module', {
          courseId: 'c1',
          ...row,
          visibility: 'hidden',
        }),
      );
      expect(await publish()).toEqual({ outcome: 'content_changed' });
      expect(course1().status).toBe('draft');
      expect(events(fake)).toEqual([]);
    },
  );

  it('reports already_published when another request published it first', async () => {
    const { fake, publish } = direct();
    fake.interfereOnce(() =>
      fake.put('course', {
        courseId: 'c1',
        title: 'Intro',
        status: 'published',
        publishedAt: FIRST_PUBLISHED,
        updatedAt: T0,
      }),
    );
    expect(await publish()).toMatchObject({ outcome: 'already_published' });
  });

  it('reports course_changed when the course moved on some other way', async () => {
    const { fake, publish } = direct();
    fake.interfereOnce(() =>
      fake.put('course', {
        courseId: 'c1',
        title: 'Intro',
        status: 'archived',
        updatedAt: T0,
      }),
    );
    expect(await publish()).toEqual({ outcome: 'course_changed' });
  });

  it('publishes an archived course with publishedAt when told to expect archived, and keeps it', async () => {
    const { publish, course1 } = direct({
      status: 'archived',
      publishedAt: FIRST_PUBLISHED,
    });
    expect(await publish({ expectedStatus: 'archived' })).toMatchObject({
      outcome: 'published',
    });
    expect(course1().publishedAt).toBe(FIRST_PUBLISHED);
  });

  it('does not report a course_changed course as published when the status is not the expected one', async () => {
    const { publish } = direct();
    expect(await publish({ expectedStatus: 'archived' })).toEqual({
      outcome: 'course_changed',
    });
  });
});

describe('submitCourseForReview', () => {
  it('submits a draft: submittedForReviewAt, a submitted event, a queue entry', async () => {
    const { fake, call, course1 } = setup();
    const result = await submitCourseForReview({ ...call, actor: instructor });
    expect(result).toMatchObject({ outcome: 'ok' });
    expect(course1()).toMatchObject({
      status: 'draft',
      submittedForReviewAt: NOW.toISOString(),
    });
    expect(fake.rowsOf('courseReviewQueueEntry')).toMatchObject([
      { courseId: 'c1', submittedAt: NOW.toISOString(), takenDown: false },
    ]);
    expect(events(fake)).toMatchObject([
      { type: 'submitted', actorRole: 'instructor' },
    ]);
    expect(notificationsOf(fake)).toEqual([]);
    expectRulesKept(fake);
  });

  it('submits a taken-down course, which stays archived and marked taken down', async () => {
    const { fake, call, course1 } = setup(takenDown());
    await submitCourseForReview({ ...call, actor: instructor });
    expect(course1()).toMatchObject({
      status: 'archived',
      submittedForReviewAt: NOW.toISOString(),
      takedown: { reason: 'Copied content' },
    });
    expect(fake.rowsOf('courseReviewQueueEntry')).toMatchObject([
      { takenDown: true },
    ]);
    expectRulesKept(fake);
  });

  it.each([
    ['waiting', waiting],
    ['taken down and waiting', waitingTakenDown],
    ['published', { status: 'published', publishedAt: FIRST_PUBLISHED }],
    ['archived', { status: 'archived', publishedAt: FIRST_PUBLISHED }],
  ])('refuses a course that is %s', async (_, course) => {
    const { fake, call } = setup(course);
    expect(await submitCourseForReview({ ...call, actor: instructor })).toEqual(
      { outcome: 'wrong_state' },
    );
    expect(fake.transactionCount()).toBe(0);
  });

  it('refuses a course with no visible content, and one whose content went in between', async () => {
    const { fake, call, course1 } = setup();
    fake.interfereOnce(() =>
      fake.put('contentItem', {
        courseId: 'c1',
        moduleId: 'm1',
        lessonId: 'l1',
        contentItemId: 'ci1',
        visibility: 'hidden',
      }),
    );
    expect(await submitCourseForReview({ ...call, actor: instructor })).toEqual(
      { outcome: 'content_changed' },
    );
    expect(course1().submittedForReviewAt).toBeUndefined();
    expect(await submitCourseForReview({ ...call, actor: instructor })).toEqual(
      { outcome: 'no_visible_content' },
    );
  });

  it('lets only one of two submissions at once through', async () => {
    const { fake, call } = setup();
    const results = await Promise.all([
      submitCourseForReview({ ...call, actor: instructor }),
      submitCourseForReview({ ...call, actor: instructor }),
    ]);
    expect(results.map((r) => r.outcome).sort()).toEqual([
      'already_decided',
      'ok',
    ]);
    expect(events(fake)).toHaveLength(1);
    expect(fake.rowsOf('courseReviewQueueEntry')).toHaveLength(1);
  });
});

describe('withdrawCourseFromReview', () => {
  it('returns a waiting draft to draft, deleting the queue entry', async () => {
    const { fake, call, course1 } = setup(waiting);
    expect(
      await withdrawCourseFromReview({ ...call, actor: instructor }),
    ).toMatchObject({ outcome: 'ok' });
    expect(course1().submittedForReviewAt).toBeUndefined();
    expect(events(fake)).toMatchObject([{ type: 'withdrawn' }]);
    expectRulesKept(fake);
  });

  it('returns a resubmitted taken-down course to taken down', async () => {
    const { fake, call, course1 } = setup(waitingTakenDown);
    await withdrawCourseFromReview({ ...call, actor: instructor });
    expect(courseReviewState(course1() as never)).toBe('taken_down');
    expect(fake.rowsOf('courseReviewQueueEntry')).toEqual([]);
    expectRulesKept(fake);
  });

  it.each([
    ['a draft', {}],
    ['published', { status: 'published', publishedAt: FIRST_PUBLISHED }],
    ['taken down', takenDown()],
    ['archived', { status: 'archived' }],
  ])('refuses %s', async (_, course) => {
    const { call } = setup(course);
    expect(
      await withdrawCourseFromReview({ ...call, actor: instructor }),
    ).toEqual({ outcome: 'wrong_state' });
  });
});

describe('approveCourse', () => {
  it('publishes a waiting draft, telling every instructor', async () => {
    const { fake, call, course1 } = setup(waiting);
    const result = await approveCourse({ ...call, actor: admin });
    expect(result).toMatchObject({ outcome: 'ok' });
    expect(course1()).toMatchObject({
      status: 'published',
      publishedAt: NOW.toISOString(),
    });
    expect(course1().submittedForReviewAt).toBeUndefined();
    expect(events(fake)).toMatchObject([
      {
        type: 'approved',
        actorId: 'a1',
        actorName: 'Ada Admin',
        actorRole: 'admin',
      },
    ]);
    expect(
      notificationsOf(fake)
        .map((n) => [n.userId, n.type])
        .sort(),
    ).toEqual([
      ['i1', 'course_review.approved'],
      ['i2', 'course_review.approved'],
    ]);
    expect(
      fake.rowsOf('notificationState').map((s) => [s.unreadCount, s.version]),
    ).toEqual([
      [1, 2],
      [1, 2],
    ]);
    expectRulesKept(fake);
  });

  it('publishes a resubmitted taken-down course and keeps its publishedAt', async () => {
    const { fake, call, course1 } = setup(waitingTakenDown);
    expect(await approveCourse({ ...call, actor: admin })).toMatchObject({
      outcome: 'ok',
    });
    expect(course1()).toMatchObject({
      status: 'published',
      publishedAt: FIRST_PUBLISHED,
    });
    expect(course1().takedown).toBeUndefined();
    expect(course1().submittedForReviewAt).toBeUndefined();
    expectRulesKept(fake);
  });

  it('refuses an admin who teaches the course', async () => {
    const { fake, call } = setup(waiting);
    expect(
      await approveCourse({ ...call, actor: { ...admin, id: 'i2' } }),
    ).toEqual({ outcome: 'teaches_course' });
    expect(fake.transactionCount()).toBe(0);
  });

  it('refuses a course that is not waiting', async () => {
    const { call } = setup();
    expect(await approveCourse({ ...call, actor: admin })).toEqual({
      outcome: 'wrong_state',
    });
  });

  it('says not_found for an unknown course', async () => {
    const { fake } = setup(waiting);
    expect(
      await approveCourse({
        coreTable: fake.service,
        courseId: 'nope',
        actor: admin,
      }),
    ).toEqual({ outcome: 'not_found' });
  });

  it('refuses when the last visible item was hidden, before and after the check', async () => {
    const { fake, call, course1 } = setup(waiting);
    const hide = () =>
      fake.put('contentItem', {
        courseId: 'c1',
        moduleId: 'm1',
        lessonId: 'l1',
        contentItemId: 'ci1',
        visibility: 'hidden',
      });
    fake.interfereOnce(hide);
    expect(await approveCourse({ ...call, actor: admin })).toEqual({
      outcome: 'content_changed',
    });
    expect(await approveCourse({ ...call, actor: admin })).toEqual({
      outcome: 'no_visible_content',
    });
    expect(course1().status).toBe('draft');
    expect(events(fake)).toEqual([]);
    expect(notificationsOf(fake)).toEqual([]);
  });

  it('gives the second of two decisions on one submission already_decided, with one event and one set of notifications', async () => {
    const { fake, call } = setup(waiting);
    const results = await Promise.all([
      approveCourse({ ...call, actor: admin }),
      requestCourseChanges({
        ...call,
        actor: { ...admin, id: 'a2' },
        message: 'Fix it',
      }),
    ]);
    expect(results.map((r) => r.outcome).sort()).toEqual([
      'already_decided',
      'ok',
    ]);
    expect(events(fake)).toHaveLength(1);
    expect(notificationsOf(fake)).toHaveLength(2);
    expectRulesKept(fake);
  });

  it('gives an approval racing a withdrawal already_decided too', async () => {
    const { fake, call } = setup(waiting);
    fake.interfereOnce(() =>
      fake.put('course', {
        courseId: 'c1',
        title: 'Intro',
        status: 'draft',
        updatedAt: T0,
      }),
    );
    expect(await approveCourse({ ...call, actor: admin })).toEqual({
      outcome: 'already_decided',
    });
  });

  it('retries when an instructor got another notification meanwhile, instead of reporting already_decided', async () => {
    const { fake, call, course1 } = setup(waiting);
    fake.interfereOnce(() =>
      fake.put('notificationState', {
        userId: 'i1',
        unreadCount: 3,
        version: 7,
      }),
    );
    expect(await approveCourse({ ...call, actor: admin })).toMatchObject({
      outcome: 'ok',
    });
    expect(course1().status).toBe('published');
    expect(events(fake)).toHaveLength(1);
    expect(fake.get('notificationState', { userId: 'i1' })).toMatchObject({
      unreadCount: 4,
      version: 8,
    });
    expectRulesKept(fake);
  });
});

describe('requestCourseChanges', () => {
  it('returns a waiting draft to draft with the feedback in event and notifications', async () => {
    const { fake, call, course1 } = setup(waiting);
    const result = await requestCourseChanges({
      ...call,
      actor: admin,
      message: '  Add a lesson  ',
    });
    expect(result).toMatchObject({ outcome: 'ok' });
    expect(course1()).toMatchObject({ status: 'draft' });
    expect(course1().submittedForReviewAt).toBeUndefined();
    expect(events(fake)).toMatchObject([
      {
        type: 'changes_requested',
        actorRole: 'admin',
        message: 'Add a lesson',
      },
    ]);
    expect(notificationsOf(fake).map((n) => n.type)).toEqual([
      'course_review.changes_requested',
      'course_review.changes_requested',
    ]);
    expect(notificationsOf(fake)[0].body).toContain('Add a lesson');
    expectRulesKept(fake);
  });

  it('returns a resubmitted taken-down course to taken down', async () => {
    const { fake, call, course1 } = setup(waitingTakenDown);
    await requestCourseChanges({ ...call, actor: admin, message: 'No' });
    expect(courseReviewState(course1() as never)).toBe('taken_down');
    expectRulesKept(fake);
  });

  it.each(['', '   ', 'x'.repeat(COURSE_REVIEW_MESSAGE_MAX + 1)])(
    'refuses a message of %#',
    async (message) => {
      const { call } = setup(waiting);
      await expect(
        requestCourseChanges({ ...call, actor: admin, message }),
      ).rejects.toBeInstanceOf(InvalidRequestError);
    },
  );

  it('accepts a message of exactly the maximum', async () => {
    const { call } = setup(waiting);
    expect(
      await requestCourseChanges({
        ...call,
        actor: admin,
        message: 'x'.repeat(COURSE_REVIEW_MESSAGE_MAX),
      }),
    ).toMatchObject({ outcome: 'ok' });
  });

  it('refuses an instructor of the course, and a course not waiting', async () => {
    const { call } = setup(waiting);
    expect(
      await requestCourseChanges({
        ...call,
        actor: { ...admin, id: 'i1' },
        message: 'No',
      }),
    ).toEqual({ outcome: 'teaches_course' });
    const other = setup();
    expect(
      await requestCourseChanges({
        ...other.call,
        actor: admin,
        message: 'No',
      }),
    ).toEqual({ outcome: 'wrong_state' });
  });
});

describe('takeDownCourse', () => {
  it('takes down a published course, recording who, why and the status it had', async () => {
    const { fake, call, course1 } = setup({
      status: 'published',
      publishedAt: FIRST_PUBLISHED,
    });
    expect(
      await takeDownCourse({ ...call, actor: admin, message: 'Plagiarised' }),
    ).toMatchObject({ outcome: 'ok' });
    expect(course1()).toMatchObject({
      status: 'archived',
      publishedAt: FIRST_PUBLISHED,
      takedown: {
        at: NOW.toISOString(),
        byUserId: 'a1',
        byName: 'Ada Admin',
        reason: 'Plagiarised',
        priorStatus: 'published',
      },
    });
    expect(events(fake)).toMatchObject([
      { type: 'taken_down', message: 'Plagiarised' },
    ]);
    expect(notificationsOf(fake).map((n) => n.type)).toEqual([
      'course_review.taken_down',
      'course_review.taken_down',
    ]);
    expect(fake.rowsOf('courseReviewQueueEntry')).toEqual([]);
    expectRulesKept(fake);
  });

  it('records archived as the prior status of an archived course that was published once', async () => {
    const { call, course1 } = setup({
      status: 'archived',
      publishedAt: FIRST_PUBLISHED,
    });
    await takeDownCourse({ ...call, actor: admin, message: 'Reason' });
    expect(course1().takedown?.priorStatus).toBe('archived');
  });

  it.each([
    ['a draft', {}],
    ['an archived course never published', { status: 'archived' }],
    ['a course already taken down', takenDown()],
    ['a waiting resubmitted course', waitingTakenDown],
  ])('refuses %s', async (_, course) => {
    const { call } = setup(course);
    expect(
      await takeDownCourse({ ...call, actor: admin, message: 'Reason' }),
    ).toEqual({ outcome: 'wrong_state' });
  });

  it('refuses an admin who teaches the course, and an empty reason', async () => {
    const { call } = setup({
      status: 'published',
      publishedAt: FIRST_PUBLISHED,
    });
    expect(
      await takeDownCourse({
        ...call,
        actor: { ...admin, id: 'i1' },
        message: 'Reason',
      }),
    ).toEqual({ outcome: 'teaches_course' });
    await expect(
      takeDownCourse({ ...call, actor: admin, message: ' ' }),
    ).rejects.toBeInstanceOf(InvalidRequestError);
  });

  it('lets only one of two takedowns at once through', async () => {
    const { fake, call } = setup({
      status: 'published',
      publishedAt: FIRST_PUBLISHED,
    });
    const results = await Promise.all([
      takeDownCourse({ ...call, actor: admin, message: 'One' }),
      takeDownCourse({
        ...call,
        actor: { ...admin, id: 'a2' },
        message: 'Two',
      }),
    ]);
    expect(results.map((r) => r.outcome).sort()).toEqual([
      'already_decided',
      'ok',
    ]);
    expect(events(fake)).toHaveLength(1);
  });
});

describe('restoreTakenDownCourse', () => {
  it('returns a course taken down from published to published, keeping publishedAt', async () => {
    const { fake, call, course1 } = setup(takenDown());
    expect(
      await restoreTakenDownCourse({ ...call, actor: admin }),
    ).toMatchObject({ outcome: 'ok' });
    expect(course1()).toMatchObject({
      status: 'published',
      publishedAt: FIRST_PUBLISHED,
    });
    expect(course1().takedown).toBeUndefined();
    expect(events(fake)).toMatchObject([{ type: 'restored' }]);
    expect(notificationsOf(fake).map((n) => n.type)).toEqual([
      'course_review.restored',
      'course_review.restored',
    ]);
    expectRulesKept(fake);
  });

  it('runs publish’s content check when restoring to published', async () => {
    const { fake, call, course1 } = setup(takenDown());
    fake.put('contentItem', {
      courseId: 'c1',
      moduleId: 'm1',
      lessonId: 'l1',
      contentItemId: 'ci1',
      visibility: 'hidden',
    });
    expect(await restoreTakenDownCourse({ ...call, actor: admin })).toEqual({
      outcome: 'no_visible_content',
    });
    expect(course1().takedown).toBeDefined();
  });

  it('returns a course taken down from archived to archived with no content check', async () => {
    const { fake, call, course1 } = setup(takenDown('archived'));
    fake.put('contentItem', {
      courseId: 'c1',
      moduleId: 'm1',
      lessonId: 'l1',
      contentItemId: 'ci1',
      visibility: 'hidden',
    });
    expect(
      await restoreTakenDownCourse({ ...call, actor: admin }),
    ).toMatchObject({ outcome: 'ok' });
    expect(course1()).toMatchObject({ status: 'archived' });
    expect(course1().takedown).toBeUndefined();
    expectRulesKept(fake);
  });

  it.each(['published', 'archived'] as const)(
    'deletes the queue entry of a resubmitted course taken down from %s',
    async (priorStatus) => {
      const { fake, call, course1 } = setup({
        ...waitingTakenDown,
        takedown: takedown(priorStatus),
      });
      await restoreTakenDownCourse({ ...call, actor: admin });
      expect(course1().submittedForReviewAt).toBeUndefined();
      expect(fake.rowsOf('courseReviewQueueEntry')).toEqual([]);
      expectRulesKept(fake);
    },
  );

  it.each([
    ['a draft', {}],
    ['published', { status: 'published', publishedAt: FIRST_PUBLISHED }],
    ['archived by its instructor', { status: 'archived' }],
  ])('refuses %s', async (_, course) => {
    const { call } = setup(course);
    expect(await restoreTakenDownCourse({ ...call, actor: admin })).toEqual({
      outcome: 'wrong_state',
    });
  });

  it('refuses an admin who teaches the course', async () => {
    const { call } = setup(takenDown());
    expect(
      await restoreTakenDownCourse({ ...call, actor: { ...admin, id: 'i2' } }),
    ).toEqual({ outcome: 'teaches_course' });
  });

  it('gives a restore racing a resubmission already_decided', async () => {
    const { fake, call } = setup(takenDown());
    fake.interfereOnce(() =>
      fake.put('course', {
        courseId: 'c1',
        title: 'Intro',
        ...waitingTakenDown,
        updatedAt: T0,
      }),
    );
    expect(await restoreTakenDownCourse({ ...call, actor: admin })).toEqual({
      outcome: 'already_decided',
    });
  });
});

describe('recordPublishedEvent', () => {
  const published = { status: 'published', publishedAt: FIRST_PUBLISHED };
  const stored = (type: string) => ({
    courseId: 'c1',
    eventId: `e-${type}`,
    occurredAt: T0,
    type,
    actorId: 'someone',
    actorName: 'Someone',
    actorRole: 'admin',
  });

  it('writes a system published event dated publishedAt, once', async () => {
    const { fake, call } = setup(published);
    const course = { courseId: 'c1', publishedAt: FIRST_PUBLISHED };
    expect(await recordPublishedEvent(call.coreTable, course)).toBe('recorded');
    expect(events(fake)).toMatchObject([
      {
        type: 'published',
        actorId: 'system',
        actorRole: 'system',
        occurredAt: FIRST_PUBLISHED,
      },
    ]);
    expect(await recordPublishedEvent(call.coreTable, course)).toBe(
      'already_recorded',
    );
    expect(events(fake)).toHaveLength(1);
  });

  it.each(['approved', 'restored', 'published'] as const)(
    'counts an existing %s event',
    async (type) => {
      const { fake, call } = setup(published);
      fake.put('courseReviewEvent', stored(type));
      expect(
        await recordPublishedEvent(call.coreTable, { courseId: 'c1' }),
      ).toBe('already_recorded');
    },
  );

  it('does not count a submission', async () => {
    const { fake, call } = setup(published);
    fake.put('courseReviewEvent', stored('submitted'));
    expect(
      await recordPublishedEvent(call.coreTable, { courseId: 'c1' }, NOW),
    ).toBe('recorded');
    expect(events(fake).at(-1)).toMatchObject({
      occurredAt: NOW.toISOString(),
    });
  });
});
