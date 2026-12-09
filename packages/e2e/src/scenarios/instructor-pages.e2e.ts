/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { createPublishedCourseViaApi } from '../helpers/api.js';
import { apiUserFor } from '../helpers/assignment.js';
import { PORTALS } from '../helpers/portals.js';
import { screenshot } from '../helpers/screenshots.js';
import { expect, test } from '../helpers/test.js';
import { newUser, signIn, uniqueName } from '../helpers/users.js';
import { PHONE } from '../helpers/viewport.js';

// Every instructor page says where you are: a title, one h1 and one main, in
// the states a page passes through, and the h1 takes focus after navigation.
test('every instructor page has a title, one h1 and one main', async ({
  page,
}) => {
  const ivy = newUser('Ivy', ['instructor']);
  const courseTitle = uniqueName('E2E pages course');
  const { courseId } = await createPublishedCourseViaApi(
    await apiUserFor(ivy),
    courseTitle,
  );

  const pages: { path: string; title: string | RegExp }[] = [
    { path: '/', title: 'Home · Discava' },
    { path: '/dashboard', title: 'Dashboard · Discava' },
    {
      path: `/dashboard/${courseId}`,
      title: `${courseTitle} · Dashboard · Discava`,
    },
    { path: '/my-courses', title: 'My Courses · Discava' },
    {
      path: `/my-courses/${courseId}`,
      title: `${courseTitle} · My Courses · Discava`,
    },
    {
      path: `/my-courses/${courseId}/questions`,
      title: `Questions · ${courseTitle} · Discava`,
    },
    {
      path: `/my-courses/${courseId}/reviews`,
      title: `Reviews · ${courseTitle} · Discava`,
    },
    { path: '/earnings', title: 'Earnings · Discava' },
    { path: '/profile', title: 'Profile · Discava' },
    {
      path: '/settings/notifications',
      title: 'Notification settings · Discava',
    },
    { path: '/no-such-page', title: 'Page not found · Discava' },
  ];

  await page.goto(`${PORTALS.instructor}/`);
  await signIn(page, ivy);

  for (const { path, title } of pages) {
    await test.step(`${path} has its title, one h1 and one main`, async () => {
      await page.goto(`${PORTALS.instructor}${path}`);
      await expect(page).toHaveTitle(title);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      await expect(page.getByRole('main')).toHaveCount(1);
    });
  }

  await test.step('My Courses lists the course once every page has loaded', async () => {
    await page.goto(`${PORTALS.instructor}/my-courses`);
    await expect(page.getByText(courseTitle)).toBeVisible();
    await expect(page.getByText('1 course shown')).toBeVisible();
    await screenshot(page, 'my courses after every page of courses loaded');
  });

  await test.step('the h1 takes focus after following a link', async () => {
    await page.goto(`${PORTALS.instructor}/`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const earnings = page.getByRole('link', { name: 'Earnings' }).first();
    await earnings.focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(/\/earnings$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Earnings' }),
    ).toBeFocused();
  });

  await test.step('at phone width, a link from the open sidebar leaves focus on the new h1', async () => {
    await page.setViewportSize(PHONE);
    await page.goto(`${PORTALS.instructor}/`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.getByRole('button', { name: 'Toggle Sidebar' }).click();
    const sidebar = page.getByRole('dialog');
    await expect(sidebar).toBeVisible();
    await sidebar.getByRole('link', { name: 'Earnings' }).focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(/\/earnings$/);
    await expect(sidebar).toBeHidden();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Earnings' }),
    ).toBeFocused();
    await screenshot(page, 'phone sidebar link leaves focus on the new h1');
    await page.setViewportSize({ width: 1280, height: 720 });
  });

  await test.step('a course that fails to load still has one h1', async () => {
    await page.route('**/course.view*', (route) => route.abort());
    await page.goto(`${PORTALS.instructor}/my-courses/${courseId}`);
    await expect(page.getByText("Couldn't load this course")).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page).toHaveTitle('Course · Discava');
    await screenshot(page, 'course editor load error');
  });

  await test.step('a title that cannot load leaves a neutral crumb, never the id', async () => {
    const trail = page.getByRole('navigation', { name: 'breadcrumb' });

    await page.goto(`${PORTALS.instructor}/my-courses/${courseId}`);
    await expect(page.getByText("Couldn't load this course")).toBeVisible();
    await expect(trail.getByText('Course', { exact: true })).toBeVisible();
    await expect(trail).not.toContainText(courseId);
    await screenshot(page, 'course editor breadcrumb without its title');

    await page.route('**/analytics.courseSummaries*', (route) => route.abort());
    await page.goto(`${PORTALS.instructor}/dashboard/${courseId}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(trail.getByText('Course', { exact: true })).toBeVisible();
    await expect(trail).not.toContainText(courseId);
    await screenshot(page, 'course analytics breadcrumb without its title');
  });
});

// The profile page counts the display name, says what is wrong with a long
// one, and asks before a link throws unsaved edits away.
test('the profile page guards unsaved edits and explains a long display name', async ({
  page,
}) => {
  await page.goto(`${PORTALS.instructor}/`);
  await signIn(page, newUser('Pia', ['instructor']));
  await page.goto(`${PORTALS.instructor}/profile`);
  const name = page.getByLabel('Display name');
  await expect(name).toBeVisible();

  await test.step('a display name over 60 characters says how to fix it', async () => {
    const saved = await name.inputValue();
    await name.fill('x'.repeat(61));
    await expect(
      page.getByText('Keep the display name under 60 characters'),
    ).toBeVisible();
    await screenshot(page, 'profile display name over 60 characters');
    await name.fill(saved);
    await expect(
      page.getByText(`${saved.length} / 60 characters`),
    ).toBeVisible();
  });

  await test.step('leaving with an edit asks first, and Stay keeps it', async () => {
    await page.getByLabel('Bio').fill('Unsaved words');
    await page.getByRole('link', { name: 'Earnings' }).first().click();
    await expect(page.getByText('Leave without saving?')).toBeVisible();
    await screenshot(page, 'profile leave without saving prompt');
    await page.getByRole('button', { name: 'Stay' }).click();
    await expect(page).toHaveURL(/\/profile$/);
    await expect(page.getByLabel('Bio')).toHaveValue('Unsaved words');
  });

  await test.step('saving keeps the saved words in the fields', async () => {
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Profile saved.')).toBeVisible();
    await expect(page.getByLabel('Bio')).toHaveValue('Unsaved words');
    await screenshot(page, 'profile saved keeps the saved bio');
  });
});
