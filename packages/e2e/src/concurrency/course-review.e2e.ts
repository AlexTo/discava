/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  type ApiUser,
  apiUser,
  createDraftCourseViaApi,
  createPublishedCourseViaApi,
} from '../helpers/api.js';
import { expect, test } from '../helpers/table-invariants.js';
import { uniqueName } from '../helpers/users.js';

// Two administrators approving the same submission at the same moment (FR-012):
// one wins, the other is told the course is no longer waiting, and the course
// has one `approved` event and the instructor one notification.

let instructor: ApiUser;
let courseId: string;

test.beforeEach(async () => {
  instructor = await apiUser('Ines', ['instructor']);
  ({ courseId } = await createDraftCourseViaApi(
    instructor,
    uniqueName('Approve race'),
  ));
  await instructor.instructor.course.submitForReview.mutate({ courseId });
});

test('two administrators approving at once: one succeeds, one gets CONFLICT', async () => {
  const [ada, bo] = await Promise.all([
    apiUser('Ada', ['admin']),
    apiUser('Bo', ['admin']),
  ]);

  const { updatedAt: reviewedUpTo } = await ada.admin.course.get.query({
    courseId,
  });
  const results = await Promise.allSettled([
    ada.admin.course.approve.mutate({ courseId, reviewedUpTo }),
    bo.admin.course.approve.mutate({ courseId, reviewedUpTo }),
  ]);

  const won = results.filter((result) => result.status === 'fulfilled');
  const lost = results.filter((result) => result.status === 'rejected');
  expect(won).toHaveLength(1);
  expect(lost).toHaveLength(1);
  expect(String(lost[0]?.reason)).toContain(
    'The course is no longer waiting for review',
  );
  expect((lost[0]?.reason as { data?: { code?: string } }).data?.code).toBe(
    'CONFLICT',
  );

  const course = await ada.admin.course.get.query({ courseId });
  expect(course.state).toBe('published');
  expect(
    course.history.filter((event) => event.type === 'approved'),
  ).toHaveLength(1);

  const { items } = await instructor.core.notification.list.query({});
  expect(
    items.filter((item) => item.type === 'course_review.approved'),
  ).toHaveLength(1);
});

// An administrator's approval and the instructor's withdrawal at the same
// moment (FR-012): exactly one takes effect and the other is told the course is
// no longer waiting, whichever order they land in.
test('an approval and a withdrawal at once: exactly one takes effect', async () => {
  const admin = await apiUser('Cy', ['admin']);

  const { updatedAt: reviewedUpTo } = await admin.admin.course.get.query({
    courseId,
  });
  const results = await Promise.allSettled([
    admin.admin.course.approve.mutate({ courseId, reviewedUpTo }),
    instructor.instructor.course.withdrawFromReview.mutate({ courseId }),
  ]);

  const won = results.filter((result) => result.status === 'fulfilled');
  const lost = results.filter((result) => result.status === 'rejected');
  expect(won).toHaveLength(1);
  expect(lost).toHaveLength(1);
  expect((lost[0]?.reason as { data?: { code?: string } }).data?.code).toBe(
    'CONFLICT',
  );
  expect(String(lost[0]?.reason)).toContain(
    'The course is no longer waiting for review',
  );

  const course = await admin.admin.course.get.query({ courseId });
  const types = course.history.map(({ type }) => type);
  const approved = types.includes('approved');
  const withdrawn = types.includes('withdrawn');
  expect(approved !== withdrawn).toBe(true);
  expect(course.state).toBe(approved ? 'published' : 'draft');

  const { items } = await instructor.core.notification.list.query({});
  expect(
    items.filter((item) => item.type === 'course_review.approved'),
  ).toHaveLength(approved ? 1 : 0);
});

const codeOf = (result: PromiseSettledResult<unknown>) =>
  result.status === 'rejected'
    ? (result.reason as { data?: { code?: string } }).data?.code
    : undefined;

// An administrator's takedown and the instructor's archive of a published
// course at the same moment (FR-017): the archive either lands first, and the
// takedown still applies to the archived course, or loses to the takedown. The
// course ends taken down, and the instructor can't restore it.
test('a takedown and an archive at once: the course ends taken down, never restorable by the instructor', async () => {
  const published = await createPublishedCourseViaApi(
    instructor,
    uniqueName('Takedown archive race'),
  );
  const admin = await apiUser('Dee', ['admin']);

  const results = await Promise.allSettled([
    admin.admin.course.takeDown.mutate({
      courseId: published.courseId,
      reason: 'Copied content',
    }),
    instructor.instructor.course.archive.mutate({
      courseId: published.courseId,
    }),
  ]);

  expect(results[0]?.status).toBe('fulfilled');
  if (results[1]?.status === 'rejected') {
    expect(codeOf(results[1])).toBe('PRECONDITION_FAILED');
  }
  const course = await admin.admin.course.get.query({
    courseId: published.courseId,
  });
  expect(course.state).toBe('taken_down');
  expect(course.takedown?.reason).toBe('Copied content');
  await expect(
    instructor.instructor.course.restore.mutate({
      courseId: published.courseId,
    }),
  ).rejects.toMatchObject({ data: { code: 'PRECONDITION_FAILED' } });
});

// An administrator's takedown and the instructor's restore of an archived
// course at the same moment: the restore either lands first and the takedown
// then takes the published course down, or is refused. The course never ends
// published with `takedown` set.
test('a takedown and a restore of an archived course at once: never published with a takedown', async () => {
  const published = await createPublishedCourseViaApi(
    instructor,
    uniqueName('Takedown restore race'),
  );
  await instructor.instructor.course.archive.mutate({
    courseId: published.courseId,
  });
  const admin = await apiUser('Eli', ['admin']);

  const results = await Promise.allSettled([
    admin.admin.course.takeDown.mutate({
      courseId: published.courseId,
      reason: 'Copied content',
    }),
    instructor.instructor.course.restore.mutate({
      courseId: published.courseId,
    }),
  ]);

  expect(results[0]?.status).toBe('fulfilled');
  if (results[1]?.status === 'rejected') {
    expect(codeOf(results[1])).toBe('PRECONDITION_FAILED');
  }
  const course = await admin.admin.course.get.query({
    courseId: published.courseId,
  });
  expect(course.state).toBe('taken_down');
  expect(course.takedown).toBeDefined();
});
