/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  accessTokenForClaims,
  apiClients,
  apiUser,
  publishThroughReview,
  textBody,
} from '../helpers/api.js';
import { localSubFor } from '../helpers/notification.js';
import { PORTALS } from '../helpers/portals.js';
import { screenshot } from '../helpers/screenshots.js';
import { expectAfterReloads } from '../helpers/student-portal.js';
import { expect, test } from '../helpers/test.js';
import { newUser, signIn, uniqueName } from '../helpers/users.js';
import { expectNoSidewaysScroll, PHONE } from '../helpers/viewport.js';

const COURSES = 14;

// A published course of one lesson holding one reading.
const createOneLessonCourse = async (
  instructor: Awaited<ReturnType<typeof apiUser>>,
  title: string,
) => {
  const api = instructor.instructor;
  const { courseId } = await api.course.create.mutate({ title });
  const { moduleId } = await api.module.create.mutate({
    courseId,
    title: 'Module 1',
  });
  const { lessonId } = await api.lesson.create.mutate({
    courseId,
    moduleId,
    title: 'Lesson 1',
  });
  const { contentItemId } = await api.contentItem.createText.mutate({
    courseId,
    moduleId,
    lessonId,
    title: 'Only reading',
    body: textBody('Only reading'),
  });
  await publishThroughReview(instructor, courseId);
  return { courseId, moduleId, lessonId, contentItemId };
};

// A learner with more courses than a page holds: My Learning shows 12 cards
// with exact counts and "Show more", and the home page shows the course last
// active in plus three others, leaving every enrolled course out of "Courses
// to start".
test('My Learning pages a learner’s courses, and the home page stays short', async ({
  page,
}) => {
  const instructor = await apiUser('Ivy', ['instructor']);
  const prefix = uniqueName('E2E paging');
  const titles: string[] = [];
  const courses: Awaited<ReturnType<typeof createOneLessonCourse>>[] = [];

  await test.step('an instructor publishes 14 courses', async () => {
    for (let i = 0; i < COURSES; i++) {
      const title = `${prefix} ${String(i).padStart(2, '0')}`;
      titles.push(title);
      courses.push(await createOneLessonCourse(instructor, title));
    }
  });

  const learner = newUser('Pat', ['student']);
  await test.step('a learner enrols in all of them and completes one', async () => {
    const student = apiClients(
      await accessTokenForClaims(learner.username, {
        sub: localSubFor(learner.username),
        username: learner.username,
        email: learner.email,
        email_verified: true,
        given_name: learner.givenName,
        family_name: learner.familyName,
        name: `${learner.givenName} ${learner.familyName}`,
        'cognito:groups': learner.roles,
      }),
    );
    // Enrolled in order, so the last course is the most recently active.
    for (const { courseId } of courses) {
      await student.core.course.enrol.mutate({ courseId });
    }
    await student.core.contentItem.complete.mutate(courses[0]!);
  });

  await test.step('My Learning shows a page, exact counts and Show more', async () => {
    await page.goto(`${PORTALS.student}/my-learning`);
    await signIn(page, learner);
    // The finished course moves to Completed once progress is recalculated.
    await expectAfterReloads(page, async () => {
      await expect(
        page.getByRole('tab', { name: `In progress (${COURSES - 1})` }),
      ).toBeVisible({ timeout: 2_000 });
      await expect(
        page.getByRole('tab', { name: 'Completed (1)' }),
      ).toBeVisible();
    });
    await expect(page.getByRole('link', { name: /^Start: / })).toHaveCount(12);
    await expect(page.getByRole('button', { name: 'Show more' })).toBeVisible();
    await screenshot(page, 'my learning first page at desktop width');

    await page.setViewportSize(PHONE);
    await expect(page.getByRole('button', { name: 'Show more' })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'my learning first page at phone width');

    await page.getByRole('button', { name: 'Show more' }).click();
    await expect(page.getByRole('link', { name: /^Start: / })).toHaveCount(
      COURSES - 1,
    );
    await expect(page.getByRole('button', { name: 'Show more' })).toHaveCount(
      0,
    );
    // Show more went with the last page: focus moved to the new cards.
    await expect(page.locator('body')).not.toBeFocused();
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'my learning after show more at phone width');

    await page.setViewportSize({ width: 1280, height: 720 });
    await screenshot(page, 'my learning after show more at desktop width');
  });

  await test.step('the home page shows four courses and offers none of the 14', async () => {
    await page.goto(`${PORTALS.student}/`);
    await expect(
      page.getByRole('heading', { name: /^Welcome back,/ }),
    ).toBeVisible();
    // The most recently enrolled course is the most recently active one.
    const last = titles[COURSES - 1] as string;
    await expect(page.getByRole('heading', { name: last })).toBeVisible();
    const others = page.getByRole('region', { name: 'Your other courses' });
    await expect(others.getByRole('link', { name: /^Start: / })).toHaveCount(3);
    const toStart = page.getByRole('region', { name: 'Courses to start' });
    await expect(toStart).toBeVisible();
    await expect(toStart.getByText(prefix)).toHaveCount(0);
    await screenshot(page, 'the home page with a full set of courses');
  });
});
