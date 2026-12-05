/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  type ApiUser,
  apiUser,
  createDraftCourseViaApi,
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

  const results = await Promise.allSettled([
    ada.admin.course.approve.mutate({ courseId }),
    bo.admin.course.approve.mutate({ courseId }),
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

  const results = await Promise.allSettled([
    admin.admin.course.approve.mutate({ courseId }),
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
