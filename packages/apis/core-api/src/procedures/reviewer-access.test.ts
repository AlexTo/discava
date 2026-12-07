/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { callerFor } from '@discava/common-server-utils/trpc-testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appRouter } from '../router.js';

// contracts/core-api-reviewer-access.md: which procedures accept an
// administrator reviewing a course they are not enrolled in, and which refuse
// them exactly as they refuse any user who is not enrolled. One in-memory
// table behind the whole router.

type Records = Record<string, unknown>;
let records: Records;
let writes: string[];

const WRITE_METHODS = [
  'put',
  'create',
  'update',
  'patch',
  'delete',
  'remove',
  'upsert',
];

const result = (data: unknown) => ({
  go: async () => ({ data, cursor: undefined, unprocessed: [] }),
});

const entity = (name: string) =>
  new Proxy(
    {},
    {
      get: (_, method: string) => {
        if (method === 'get') {
          return (key: unknown) =>
            result(Array.isArray(key) ? [] : (records[name] ?? null));
        }
        if (method === 'query') {
          return new Proxy({}, { get: () => () => result([]) });
        }
        if (WRITE_METHODS.includes(method)) {
          return () => {
            writes.push(`${name}.${method}`);
            return result(null);
          };
        }
        return undefined;
      },
    },
  );

vi.mock('@discava/common-server-utils/lesson-media', () => ({
  getCloudFrontVideoUrl: vi.fn(async (key: string) => `https://media/${key}`),
  getSignedCloudFrontFileUrl: vi.fn(
    async (key: string) => `https://file/${key}`,
  ),
  getSignedCloudFrontCookies: vi.fn(async () => ['CloudFront-Policy=abc']),
}));

vi.mock('@discava/core-table', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@discava/core-table')>()),
  createCoreTableService: vi.fn(async () => ({
    entities: new Proxy({}, { get: (_, name: string) => entity(name) }),
    transaction: {
      // Every transaction is cancelled, as its own conditions would for a
      // caller who may not write: nothing lands in `writes`.
      write: () => {
        return {
          go: async () => ({
            canceled: true,
            data: [{ code: 'ConditionalCheckFailed' }, { code: 'None' }],
          }),
        };
      },
    },
    collections: {
      curriculum: () => ({
        go: async () => ({
          data: {
            course: [records.course],
            module: [records.module],
            lesson: [records.lesson],
            contentItem: records.items,
          },
        }),
      }),
    },
  })),
}));

const COURSE = 'course-1';
const ref = {
  courseId: COURSE,
  moduleId: 'module-1',
  lessonId: 'lesson-1',
};
const item = { ...ref, contentItemId: 'video-1' };
const post = { ...ref, threadId: 'thread-1', postId: 'thread-1' };

const stamp = {
  courseId: COURSE,
  visibility: 'visible',
  order: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const states = {
  draft: { status: 'draft' },
  in_review: {
    status: 'draft',
    submittedForReviewAt: '2026-01-02T00:00:00.000Z',
  },
  published: { status: 'published' },
  taken_down: {
    status: 'draft',
    takedown: { reason: 'Secret', at: '2026-01-02T00:00:00.000Z' },
  },
  archived: { status: 'archived' },
} as const;
type State = keyof typeof states;
const REVIEWABLE: State[] = [
  'in_review',
  'published',
  'taken_down',
  'archived',
];

const video = {
  ...stamp,
  ...ref,
  contentItemId: 'video-1',
  type: 'video',
  title: 'Video',
  status: 'ready',
  s3Key: 'courses/course-1/content-items/video-1/nonce-1/master.m3u8',
  mimeType: 'video/mp4',
  quizVersion: 1,
  questions: [
    {
      questionId: 'q1',
      kind: 'single',
      prompt: 'P',
      options: [{ optionId: 'o1', text: 'A' }],
      atSeconds: 5,
      contentHash: 'h',
    },
  ],
  answerKey: { q1: { correctOptionIds: ['o1'] } },
};
const quiz = {
  ...stamp,
  ...ref,
  contentItemId: 'quiz-1',
  type: 'quiz',
  title: 'Quiz',
  status: 'ready',
  questions: [
    {
      questionId: 'q1',
      kind: 'single',
      prompt: 'P',
      options: [{ optionId: 'o1', text: 'A' }],
    },
  ],
  answerKey: { q1: { correctOptionIds: ['o1'], explanation: 'SECRET' } },
  settings: {
    passMarkPercent: 50,
    attemptsAllowed: null,
    revealAnswers: 'never',
    shuffleQuestions: false,
    shuffleOptions: false,
  },
  quizVersion: 1,
  questionsHash: 'qh',
};
const file = {
  ...stamp,
  ...ref,
  contentItemId: 'file-1',
  type: 'file',
  title: 'File',
  status: 'ready',
  fileName: 'a.pdf',
  fileSize: 3,
  mimeType: 'application/pdf',
  s3Key: 'files/a.pdf',
};

const admin = { sub: 'admin-1', groups: ['admin'] };
const student = { sub: 'student-1', groups: [] as string[] };

const as = (user: { sub: string; groups: string[] }) =>
  callerFor(appRouter, user) as any;

const setCourse = (state: State, extra: object = {}) => {
  records.course = {
    courseId: COURSE,
    title: 'Course',
    priceAmount: 0,
    priceCurrency: 'USD',
    createdAt: stamp.createdAt,
    updatedAt: stamp.updatedAt,
    ...states[state],
    ...extra,
  };
};

beforeEach(() => {
  writes = [];
  records = {
    module: { ...stamp, ...ref, title: 'M' },
    lesson: { ...stamp, ...ref, title: 'L', kind: 'lesson' },
    items: [video, quiz, file],
    contentItem: video,
    coursePreview: {
      courseId: COURSE,
      status: 'ready',
      s3Key: 'courses/course-1/preview/nonce-9/master.m3u8',
      durationSeconds: 30,
      captionTracks: [],
    },
  };
  setCourse('in_review');
});

const errorOf = async (call: () => Promise<unknown>) => {
  try {
    await call();
  } catch (error) {
    const { code, message } = error as { code: string; message: string };
    return { code, message };
  }
  return undefined;
};

describe('reading as a reviewer', () => {
  it.each(REVIEWABLE)(
    'course.view in a %s course says viewer: reviewer',
    async (state) => {
      setCourse(state);
      const view = await as(admin).course.view({ courseId: COURSE });
      expect(view.viewer).toBe('reviewer');
      expect(view.modules[0].lessons[0].contentItems).toHaveLength(3);
    },
  );

  it('course.view says viewer: learner for an enrolled administrator', async () => {
    records.enrolment = {
      courseId: COURSE,
      userId: 'admin-1',
      status: 'active',
    };
    expect((await as(admin).course.view({ courseId: COURSE })).viewer).toBe(
      'learner',
    );
  });

  it('course.view says viewer: learner for an enrolled student', async () => {
    setCourse('published');
    records.enrolment = {
      courseId: COURSE,
      userId: 'student-1',
      status: 'active',
    };
    expect((await as(student).course.view({ courseId: COURSE })).viewer).toBe(
      'learner',
    );
  });

  it('course.view of a draft is NOT_FOUND for an administrator who is not enrolled', async () => {
    setCourse('draft');
    expect(
      await errorOf(() => as(admin).course.view({ courseId: COURSE })),
    ).toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it.each([
    ['published', 'FORBIDDEN'],
    ['in_review', 'NOT_FOUND'],
    ['archived', 'NOT_FOUND'],
    ['draft', 'NOT_FOUND'],
  ] as const)(
    'course.view of a %s course is %s for a student who is not enrolled',
    async (state, code) => {
      setCourse(state);
      expect(
        await errorOf(() => as(student).course.view({ courseId: COURSE })),
      ).toMatchObject({ code });
    },
  );

  it.each(REVIEWABLE)(
    'course.reviewLanding returns the public view of a %s course',
    async (state) => {
      setCourse(state);
      const landing = await as(admin).course.reviewLanding({
        courseId: COURSE,
      });
      expect(landing).toMatchObject({
        courseId: COURSE,
        modules: [{ lessons: [{ lessonId: 'lesson-1', freePreview: false }] }],
        preview: { durationSeconds: 30 },
      });
      expect(JSON.stringify(landing)).not.toMatch(/Secret|takedown/);
    },
  );

  it('course.reviewLanding is NOT_FOUND for a draft, and for anyone who is not an administrator', async () => {
    setCourse('draft');
    expect(
      await errorOf(() => as(admin).course.reviewLanding({ courseId: COURSE })),
    ).toMatchObject({ code: 'NOT_FOUND' });
    setCourse('published');
    expect(
      await errorOf(() =>
        as(student).course.reviewLanding({ courseId: COURSE }),
      ),
    ).toMatchObject({ code: 'NOT_FOUND' });
    expect(
      await errorOf(() =>
        callerFor(appRouter).course.reviewLanding({ courseId: COURSE }),
      ),
    ).toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('course.reviewLanding is NOT_FOUND for a course that does not exist', async () => {
    records.course = undefined;
    expect(
      await errorOf(() => as(admin).course.reviewLanding({ courseId: COURSE })),
    ).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('course.publicView stays closed to an unpublished course', async () => {
    expect(
      await errorOf(() =>
        callerFor(appRouter).course.publicView({ courseId: COURSE }),
      ),
    ).toMatchObject({ code: 'NOT_FOUND' });
  });

  it.each(REVIEWABLE)(
    'course.reviewPreviewVideoUrl signs the preview of a %s course',
    async (state) => {
      setCourse(state);
      const out = await as(admin).course.reviewPreviewVideoUrl({
        courseId: COURSE,
      });
      expect(out).toMatchObject({
        url: 'https://media/courses/course-1/preview/nonce-9/master.m3u8',
        versionId: 'nonce-9',
        withCredentials: true,
      });
    },
  );

  it('course.reviewPreviewVideoUrl is NOT_FOUND for a draft and for anyone who is not an administrator', async () => {
    setCourse('draft');
    expect(
      await errorOf(() =>
        as(admin).course.reviewPreviewVideoUrl({ courseId: COURSE }),
      ),
    ).toMatchObject({ code: 'NOT_FOUND' });
    setCourse('published');
    expect(
      await errorOf(() =>
        as(student).course.reviewPreviewVideoUrl({ courseId: COURSE }),
      ),
    ).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('contentItem.videoUrl gives a reviewer the video and its question count in every reviewable state', async () => {
    for (const state of REVIEWABLE) {
      setCourse(state);
      const out = await as(admin).contentItem.videoUrl(item);
      expect(out).toMatchObject({ withCredentials: true, questionCount: 1 });
    }
  });

  it('contentItem.videoUrl still counts no questions for an enrolled learner of an archived course', async () => {
    setCourse('archived');
    records.enrolment = {
      courseId: COURSE,
      userId: 'student-1',
      status: 'active',
    };
    expect(await as(student).contentItem.videoUrl(item)).toMatchObject({
      questionCount: 0,
    });
  });

  it('contentItem.fileUrl gives a reviewer the file link', async () => {
    records.contentItem = file;
    expect(
      await as(admin).contentItem.fileUrl({ ...item, contentItemId: 'file-1' }),
    ).toEqual({ url: 'https://file/files/a.pdf' });
  });

  it('quiz.view gives a reviewer the questions and no answer key', async () => {
    records.contentItem = quiz;
    const out = await as(admin).quiz.view({ ...item, contentItemId: 'quiz-1' });
    expect(out.questions).toHaveLength(1);
    expect(JSON.stringify(out)).not.toMatch(/SECRET|answerKey/);
  });

  it.each(REVIEWABLE)(
    'videoQuestion.view gives a reviewer the questions of a %s course',
    async (state) => {
      setCourse(state);
      const out = await as(admin).videoQuestion.view(item);
      expect(out.questions).toHaveLength(1);
      expect(out.answers).toEqual({});
      expect(JSON.stringify(out)).not.toMatch(/correctOptionIds/);
    },
  );

  it('videoQuestion.answer grades a reviewer without writing anything', async () => {
    const out = await as(admin).videoQuestion.answer({
      ...item,
      questionId: 'q1',
      optionIds: ['o1'],
      contentHash: 'h',
    });
    expect(out).toMatchObject({ optionIds: ['o1'], recorded: false });
    expect(writes).toEqual([]);
  });

  it('videoQuestion.view still gives an enrolled learner none in a course that is not published', async () => {
    setCourse('archived');
    records.enrolment = {
      courseId: COURSE,
      userId: 'student-1',
      status: 'active',
    };
    expect(await as(student).videoQuestion.view(item)).toEqual({
      quizVersion: 0,
      questions: [],
      answers: {},
    });
  });

  it('announcement.list, discussion.listQuestions and discussion.thread accept a reviewer', async () => {
    expect(
      await as(admin).announcement.list({ courseId: COURSE }),
    ).toMatchObject({ items: [] });
    expect(await as(admin).discussion.listQuestions(ref)).toMatchObject({
      items: [],
    });
    // The thread is not stored: reaching "not found" means access was granted.
    expect(
      await errorOf(() =>
        as(admin).discussion.thread({ ...ref, threadId: 'thread-1' }),
      ),
    ).toMatchObject({ code: 'NOT_FOUND' });
    expect(writes).toEqual([]);
  });

  it('discussion reads refuse an administrator of a draft, as anyone not enrolled', async () => {
    setCourse('draft');
    expect(
      await errorOf(() => as(admin).discussion.listQuestions(ref)),
    ).toMatchObject({ code: 'NOT_FOUND' });
    expect(
      await errorOf(() => as(admin).announcement.list({ courseId: COURSE })),
    ).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('discussion reads refuse a student who is not enrolled in a published course', async () => {
    setCourse('published');
    expect(
      await errorOf(() => as(student).discussion.listQuestions(ref)),
    ).toMatchObject({ code: 'FORBIDDEN' });
  });
});

// Every write, with input that passes validation.
const quizRef = { ...item, contentItemId: 'quiz-1' };
const WRITES: Record<string, unknown> = {
  'contentItem.complete': item,
  'contentItem.saveVideoPosition': {
    ...item,
    versionId: 'nonce-1',
    positionSeconds: 1,
    durationSeconds: 10,
  },
  'quiz.submitAttempt': { ...quizRef, questionsHash: 'qh', answers: {} },
  'assignment.uploadUrl': { ...item, fileName: 'a.pdf', fileSize: 3 },
  'assignment.submit': { ...item, objectKey: 'k', fileName: 'a.pdf' },
  'discussion.ask': { ...ref, postId: 'p1', title: 'T', body: 'B' },
  'discussion.answerPrompt': { ...ref, postId: 'p1', body: 'B' },
  'discussion.reply': { ...post, postId: 'reply-1', body: 'B' },
  'discussion.vote': { ...post, voted: true },
  'discussion.accept': { ...ref, threadId: 'thread-1', postId: 'p1' },
  'discussion.report': post,
  'discussion.removeOwn': post,
  'review.post': { courseId: COURSE, rating: 5, text: 'Great' },
  'review.edit': { courseId: COURSE, rating: 4, text: 'Fine', version: 1 },
  'review.delete': { courseId: COURSE, version: 1 },
  'course.enrol': { courseId: COURSE },
  'course.unenrol': { courseId: COURSE },
  'course.dismissFirstLessonPrompt': { courseId: COURSE },
  'payment.checkout': { courseId: COURSE },
};

const procedure = (caller: any, path: string) =>
  path.split('.').reduce((node, segment) => node[segment], caller);

describe('writes refuse a reviewer as they refuse a user who is not enrolled', () => {
  it.each(Object.keys(WRITES))('%s', async (path) => {
    for (const state of ['in_review', 'published'] as const) {
      setCourse(state);
      records.contentItem = path.startsWith('quiz.') ? quiz : video;
      const input = WRITES[path];
      const asReviewer = await errorOf(() => procedure(as(admin), path)(input));
      const asStranger = await errorOf(() =>
        procedure(as(student), path)(input),
      );
      expect(asReviewer).toBeDefined();
      expect(asReviewer?.code).not.toBe('BAD_REQUEST');
      expect(asReviewer).toEqual(asStranger);
      expect(writes).toEqual([]);
    }
  });

  it('the learner own reads are unchanged: they give a reviewer nothing of a learner (refused, or null)', async () => {
    setCourse('in_review');
    for (const [path, input] of [
      ['course.myEnrolment', { courseId: COURSE }],
      ['course.myLessonProgress', { courseId: COURSE }],
      ['course.myItemCompletions', { courseId: COURSE }],
      ['quiz.myAttempts', quizRef],
      ['assignment.mySubmission', item],
      ['certificate.requirements', { courseId: COURSE }],
      ['review.mine', { courseId: COURSE }],
      ['payment.myOrder', { courseId: COURSE }],
    ] as const) {
      records.contentItem = path.startsWith('quiz.') ? quiz : video;
      const call = procedure(as(admin), path);
      const outcome = await call(input).then(
        (value: unknown) => ({ value }),
        (error: { code: string }) => ({ code: error.code }),
      );
      // The same outcome as for a user who is not enrolled.
      const stranger = await procedure(
        as(student),
        path,
      )(input).then(
        (value: unknown) => ({ value }),
        (error: { code: string }) => ({ code: error.code }),
      );
      expect(outcome, path).toEqual(stranger);
    }
  });
});

// A new procedure has to be placed on one side of the contract.
const ACCEPTS_A_REVIEWER = [
  'course.view',
  'course.reviewLanding',
  'review.reviewLandingSummary',
  'review.reviewLandingList',
  'course.reviewPreviewVideoUrl',
  'contentItem.videoUrl',
  'contentItem.fileUrl',
  'quiz.view',
  'videoQuestion.view',
  'videoQuestion.answer',
  'transcript.search',
  'announcement.list',
  'discussion.listQuestions',
  'discussion.thread',
];

const DOES_NOT = [
  ...Object.keys(WRITES),
  // The learner's own reads, which throw for a reviewer.
  'course.myEnrolment',
  'course.myEnrolments',
  'course.myLessonProgress',
  'course.myItemCompletions',
  'quiz.myAttempts',
  'assignment.mySubmission',
  'assignment.submissionFileUrl',
  'certificate.requirements',
  'certificate.myCertificates',
  'certificate.pdf',
  'certificate.recordLinkedInClick',
  'review.mine',
  'payment.myOrder',
  'payment.requestRefund',
  // Reads that do not depend on enrolment or on who reads.
  'course.listByInstructor',
  'course.publicList',
  'course.publicSearch',
  'course.publicSuggest',
  'course.publicView',
  'course.previewVideoUrl',
  'freePreview.lesson',
  'freePreview.videoUrl',
  'freePreview.fileUrl',
  'instructorProfile.publicView',
  'category.list',
  'category.bySlug',
  'certificate.verify',
  'coupon.preview',
  'payment.available',
  'review.list',
  'review.summary',
];

describe('every procedure is placed on a side of the reviewer contract', () => {
  const all = Object.keys(appRouter._def.procedures);
  const listed = [...ACCEPTS_A_REVIEWER, ...DOES_NOT];

  it('lists no procedure twice', () => {
    expect(listed.filter((p, i) => listed.indexOf(p) !== i)).toEqual([]);
  });

  it('lists only procedures that exist', () => {
    expect(listed.filter((path) => !all.includes(path))).toEqual([]);
  });

  it('places every procedure, apart from notifications, which are about the caller alone', () => {
    const unplaced = all.filter(
      (path) => !listed.includes(path) && !path.startsWith('notification.'),
    );
    expect(unplaced).toEqual([]);
  });
});
