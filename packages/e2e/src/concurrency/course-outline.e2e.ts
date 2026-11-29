/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  addCourseInstructor,
  apiUser,
  createPublishedCourseViaApi,
  textBody,
} from '../helpers/api.js';
import { expect, test } from '../helpers/table-invariants.js';
import { uniqueName } from '../helpers/users.js';

// Two instructors of one course change its structure at the same moment. The
// course-outline stream feature rebuilds from the table, so however its
// batches interleave, the stored outline ends up matching the curriculum
// (the table-invariants fixture checks that after the test), and the learner's
// card names the lesson that is next in the final order (spec FR-011).
test('two instructors changing a course at once leave its outline matching', async () => {
  const first = await apiUser('Ines', ['instructor']);
  const second = await apiUser('Ivo', ['instructor']);
  const student = await apiUser('Sam', ['student']);
  const course = await createPublishedCourseViaApi(
    first,
    uniqueName('Outline race'),
  );
  const { courseId, moduleId } = course;
  await addCourseInstructor(courseId, second);
  await student.core.course.enrol.mutate({ courseId });

  // Two more lessons, each created, filled and shown by a different
  // instructor, while the other puts the lessons in a new order.
  const addLesson = async (who: typeof first, title: string) => {
    const { lessonId } = await who.instructor.lesson.create.mutate({
      courseId,
      moduleId,
      title,
    });
    const { contentItemId } =
      await who.instructor.contentItem.createText.mutate({
        courseId,
        moduleId,
        lessonId,
        title: `${title} reading`,
        body: textBody(title),
      });
    await who.instructor.contentItem.publish.mutate({
      courseId,
      moduleId,
      lessonId,
      contentItemId,
    });
    await who.instructor.lesson.publish.mutate({
      courseId,
      moduleId,
      lessonId,
    });
    return lessonId;
  };

  const [lessonB, lessonC] = await Promise.all([
    addLesson(first, 'Second lesson'),
    addLesson(second, 'Third lesson'),
  ]);
  await Promise.all([
    first.instructor.lesson.reorder.mutate({
      courseId,
      moduleId,
      lessonIds: [lessonC, lessonB, course.lessonId],
    }),
    second.instructor.lesson.reorder.mutate({
      courseId,
      moduleId,
      lessonIds: [lessonB, lessonC, course.lessonId],
    }),
  ]).catch(() => undefined);

  // Whichever order won, the learner's next lesson is the first in it.
  const final = await first.instructor.lesson.reorder.mutate({
    courseId,
    moduleId,
    lessonIds: [lessonC, lessonB, course.lessonId],
  });
  const expectedFirst = final.map(({ lessonId }) => lessonId)[0];

  await expect(async () => {
    const { items } = await student.core.course.myEnrolments.query({
      status: 'active',
    });
    expect(
      items.find((item) => item.courseId === courseId)?.nextLesson?.lessonId,
    ).toBe(expectedFirst);
  }).toPass({ timeout: 60_000 });

  await first.instructor.course.archive.mutate({ courseId });
});
