/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { apiUser, publishThroughReview, textBody } from '../helpers/api.js';
import { createPublishedCourse } from '../helpers/instructor-portal.js';
import { PORTALS } from '../helpers/portals.js';
import { screenshot } from '../helpers/screenshots.js';
import {
  enrol,
  expectAfterReloads,
  markItemDone,
  openCourse,
  startFirstLesson,
} from '../helpers/student-portal.js';
import { expect, test } from '../helpers/test.js';
import { newUser, signIn, uniqueName } from '../helpers/users.js';

// A student's own view of their learning: My Learning sorts their courses into
// in progress and completed, the home page offers to continue where they left
// off, and signing out leaves them on the public pages.
test('a student keeps track of their courses, then signs out', async ({
  browser,
}) => {
  const finished = uniqueName('E2E finished course');
  const unfinished = uniqueName('E2E unfinished course');
  const instructor = await browser.newPage();
  const student = await browser.newPage();

  await test.step('an instructor publishes two courses', async () => {
    await instructor.goto(`${PORTALS.instructor}/my-courses`);
    await signIn(instructor, newUser('Ivy', ['instructor']));
    await createPublishedCourse(instructor, {
      title: finished,
      readings: ['Only reading'],
    });
    await createPublishedCourse(instructor, {
      title: unfinished,
      readings: ['First reading', 'Second reading'],
    });
  });

  await test.step('a student finishes one and starts the other', async () => {
    await openCourse(student, finished);
    await enrol(student, newUser('Sam', ['student']));
    await startFirstLesson(student);
    await markItemDone(student, 'Only reading');

    await openCourse(student, unfinished);
    await enrol(student);
    await startFirstLesson(student);
    await markItemDone(student, 'First reading');
  });

  await test.step('My Learning sorts them into in progress and completed', async () => {
    const myLearningButton = student
      .getByRole('banner')
      .getByRole('link', { name: 'My Learning' });
    // Still a button in the top bar at desktop width.
    await expect(myLearningButton).toBeVisible();
    await myLearningButton.click();
    // Both tabs, and "Continue" once the unfinished course's progress is
    // above 0%: each comes from the progress recalculation, a few seconds
    // after the item was marked done.
    await expectAfterReloads(student, async () => {
      await expect(
        student.getByRole('tab', { name: 'In progress (1)' }),
      ).toBeVisible({ timeout: 2_000 });
      await expect(
        student.getByRole('tab', { name: 'Completed (1)' }),
      ).toBeVisible();
      await expect(
        student.getByRole('link', { name: `Continue: ${unfinished}` }),
      ).toBeVisible({ timeout: 2_000 });
    });
    // Course titles sit directly under the page's h1.
    await expect(
      student.getByRole('heading', { level: 2, name: unfinished }),
    ).toBeVisible();
    await screenshot(student, 'my learning in progress with h2 course title');

    await student.getByRole('tab', { name: 'Completed (1)' }).click();
    await expect(
      student.getByRole('link', { name: `Review: ${finished}` }),
    ).toBeVisible();
    await expect(
      student.getByRole('heading', { level: 2, name: finished }),
    ).toBeVisible();
    await screenshot(student, 'my learning completed with h2 course title');

    // Back on In progress after the Completed tab was opened, the counts are
    // still the ones the In progress page loaded.
    await student.getByRole('tab', { name: 'In progress (1)' }).click();
    await expect(
      student.getByRole('link', { name: `Continue: ${unfinished}` }),
    ).toBeVisible();
    await expect(
      student.getByRole('tab', { name: 'Completed (1)' }),
    ).toBeVisible();
    await screenshot(student, 'my learning in progress after completed opened');
  });

  await test.step('the home page offers to continue the unfinished one', async () => {
    await student.goto(PORTALS.student);
    await expect(
      student.getByRole('heading', { level: 1, name: 'Welcome back, Sam' }),
    ).toBeVisible();
    await expect(
      student.getByRole('link', { name: `Continue: ${unfinished}` }).first(),
    ).toBeVisible();
  });

  await test.step('signing out leaves them signed out', async () => {
    await student.getByRole('button', { name: 'Open user menu' }).click();
    await student.getByRole('menuitem', { name: 'Sign out' }).click();
    await student.waitForURL(`${PORTALS.student}/`);
    await expect(student.getByRole('link', { name: 'Sign in' })).toBeVisible();
    await expect(
      student.getByRole('link', { name: 'My Learning' }),
    ).toHaveCount(0);
  });
});

// A learner's card follows what the instructor does to the course. The card
// is built from the course's outline, which the course-outline stream feature
// rebuilds after each structural change, so each change shows within a minute:
// the page is reloaded until it does, never after a fixed sleep.
test('a learner’s card follows the instructor’s changes to the course', async ({
  browser,
}) => {
  const title = uniqueName('E2E outline course');
  const instructor = await apiUser('Olive', ['instructor']);
  const api = instructor.instructor;
  const student = await browser.newPage();

  const { courseId } = await api.course.create.mutate({ title });
  const { moduleId } = await api.module.create.mutate({
    courseId,
    title: 'Unit One',
  });
  const lessons: Record<string, string> = {};
  const readings: Record<string, string> = {};
  for (const name of ['Alpha', 'Beta', 'Gamma']) {
    const { lessonId } = await api.lesson.create.mutate({
      courseId,
      moduleId,
      title: `${name} lesson`,
    });
    lessons[name] = lessonId;
    const { contentItemId } = await api.contentItem.createText.mutate({
      courseId,
      moduleId,
      lessonId,
      title: `${name} reading`,
      body: textBody(name),
    });
    readings[name] = contentItemId;
  }
  await publishThroughReview(instructor, courseId);

  const complete = async (name: string) => {
    await student.goto(
      `${PORTALS.student}/learn/${courseId}/lesson/${lessons[name]}`,
    );
    await markItemDone(student, `${name} reading`);
  };
  // Reloads My Learning until the course's card shows `text`.
  const expectCard = async (text: string | RegExp) => {
    await student.goto(`${PORTALS.student}/my-learning`);
    await expectAfterReloads(student, async () => {
      await expect(student.getByText(text)).toBeVisible({ timeout: 2_000 });
    });
  };

  await test.step('a learner completes the first two lessons', async () => {
    await openCourse(student, title);
    await enrol(student, newUser('Lena', ['student']));
    await complete('Alpha');
    await complete('Beta');
    await expectCard('Gamma lesson');
    await screenshot(student, 'card before the instructor changes anything');
  });

  const lessonKey = (name: string) => ({
    courseId,
    moduleId,
    lessonId: lessons[name],
  });

  await test.step('a new lesson put before the next one becomes the next', async () => {
    const { lessonId } = await api.lesson.create.mutate({
      courseId,
      moduleId,
      title: 'Delta lesson',
    });
    lessons.Delta = lessonId;
    // A lesson with no items is never next, so Delta needs one.
    const { contentItemId } = await api.contentItem.createText.mutate({
      ...lessonKey('Delta'),
      title: 'Delta reading',
      body: textBody('Delta'),
    });
    await api.lesson.publish.mutate(lessonKey('Delta'));
    await api.contentItem.publish.mutate({
      ...lessonKey('Delta'),
      contentItemId,
    });
    await api.lesson.reorder.mutate({
      courseId,
      moduleId,
      lessonIds: [lessons.Alpha, lessons.Beta, lessons.Delta, lessons.Gamma],
    });
    await expectCard('Delta lesson');
    await screenshot(student, 'card after a new lesson is put next');
  });

  await test.step('a renamed module shows on the card', async () => {
    await api.module.update.mutate({
      courseId,
      moduleId,
      title: 'Unit Renamed',
    });
    await expectCard(/Module 1: Unit Renamed/);
    await screenshot(student, 'card after the module is renamed');
  });

  await test.step('a hidden lesson is skipped', async () => {
    await api.lesson.hide.mutate(lessonKey('Delta'));
    await expectCard('Gamma lesson');
    await screenshot(student, 'card after the next lesson is hidden');
  });

  await test.step('items added to a completed lesson are counted', async () => {
    await complete('Gamma');
    await student.goto(`${PORTALS.student}/my-learning`);
    await student.getByRole('tab', { name: /^Completed/ }).click();
    await expectAfterReloads(student, async () => {
      await student.getByRole('tab', { name: /^Completed/ }).click();
      await expect(
        student.getByRole('link', { name: `Review: ${title}` }),
      ).toBeVisible({ timeout: 2_000 });
    });
    for (const added of ['First addition', 'Second addition']) {
      const { contentItemId } = await api.contentItem.createText.mutate({
        ...lessonKey('Alpha'),
        title: added,
        body: textBody(added),
      });
      await api.contentItem.publish.mutate({
        ...lessonKey('Alpha'),
        contentItemId,
      });
    }
    await student.goto(`${PORTALS.student}/my-learning`);
    await expectAfterReloads(student, async () => {
      await student.getByRole('tab', { name: /^Completed/ }).click();
      await expect(student.getByText('· 2 new items')).toBeVisible({
        timeout: 2_000,
      });
    });
    await expect(
      student.getByRole('link', { name: `See what’s new: ${title}` }),
    ).toBeVisible();
    await screenshot(student, 'completed card with two new items');
  });

  await api.course.archive.mutate({ courseId });
});
