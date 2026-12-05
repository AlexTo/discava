/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { apiUser, createDraftCourseViaApi, textBody } from '../helpers/api.js';
import { expect, test } from '../helpers/test.js';
import { uniqueName } from '../helpers/users.js';

// Deleting a draft course's module or lesson while a child is created in it
// (a second tab, a co-instructor, a double click) must not leave the new child
// without a parent (#1446). Whichever request wins, the table-invariants
// fixture then checks that every lesson and content item still has its parent.

const ATTEMPTS = 6;

const settle = (requests: (() => PromiseLike<unknown>)[]) =>
  Promise.allSettled(requests.map((request) => request()));

const errorCodes = (results: PromiseSettledResult<unknown>[]) =>
  results.flatMap((result) =>
    result.status === 'rejected'
      ? [(result.reason as { data?: { code?: string } }).data?.code]
      : [],
  );

test.describe('deleting a draft course node while a child is created', () => {
  test('a module deleted while lessons are created in it leaves no orphan lesson', async () => {
    const instructor = await apiUser('Ines', ['instructor']);
    const draft = await createDraftCourseViaApi(
      instructor,
      uniqueName('Draft delete race'),
    );
    const { courseId } = draft;

    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const { moduleId } = await instructor.instructor.module.create.mutate({
        courseId,
        title: `Module ${attempt}`,
      });
      const results = await settle([
        ...Array.from(
          { length: 4 },
          (_, i) => () =>
            instructor.instructor.lesson.create.mutate({
              courseId,
              moduleId,
              title: `Lesson ${i}`,
            }),
        ),
        () =>
          instructor.instructor.module.delete.mutate({ courseId, moduleId }),
      ]);

      // A refused request asked for a retry; nothing else is acceptable.
      expect(
        errorCodes(results).every(
          (code) => code === 'CONFLICT' || code === 'NOT_FOUND',
        ),
      ).toBe(true);
    }
  });

  test('a lesson deleted while content items are created in it leaves no orphan item', async () => {
    const instructor = await apiUser('Ines', ['instructor']);
    const draft = await createDraftCourseViaApi(
      instructor,
      uniqueName('Draft delete race'),
    );
    const { courseId, moduleId } = draft;

    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const { lessonId } = await instructor.instructor.lesson.create.mutate({
        courseId,
        moduleId,
        title: `Lesson ${attempt}`,
      });
      const results = await settle([
        ...Array.from(
          { length: 4 },
          (_, i) => () =>
            instructor.instructor.contentItem.createText.mutate({
              courseId,
              moduleId,
              lessonId,
              title: `Reading ${i}`,
              body: textBody(`Reading ${i}`),
            }),
        ),
        () =>
          instructor.instructor.lesson.delete.mutate({
            courseId,
            moduleId,
            lessonId,
          }),
      ]);

      expect(
        errorCodes(results).every(
          (code) => code === 'CONFLICT' || code === 'NOT_FOUND',
        ),
      ).toBe(true);
    }
  });
});
