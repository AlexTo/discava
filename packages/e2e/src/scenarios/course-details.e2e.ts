/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { createCourse } from '../helpers/instructor-portal.js';
import { PORTALS } from '../helpers/portals.js';
import { screenshot } from '../helpers/screenshots.js';
import { expect, test } from '../helpers/test.js';
import { newUser, signIn, uniqueName } from '../helpers/users.js';

// Fixing a course's title and summary after it is created (#1675).
test('an instructor renames a course and changes its summary', async ({
  page,
}) => {
  const course = uniqueName('E2E course details');
  const renamed = uniqueName('E2E course renamed');

  await page.goto(`${PORTALS.instructor}/my-courses`);
  await signIn(page, newUser('Ivy', ['instructor']));
  await createCourse(page, {
    title: course,
    summary: 'A tyop in the summary.',
  });

  const details = page.getByRole('region', { name: 'Course details' });
  await expect(details.getByLabel('Course title')).toHaveValue(course);
  await screenshot(page, 'course details before the change');

  await details.getByLabel('Course title').fill(renamed);
  await details.getByLabel('Course summary').fill('A typo-free summary.');
  await details.getByRole('button', { name: 'Save course details' }).click();
  await expect(details.getByText('Saved')).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 1, name: renamed }),
  ).toBeVisible();
  await expect(page.getByText('A typo-free summary.').first()).toBeVisible();
  await screenshot(page, 'course details after saving the new title');

  await page.reload();
  await expect(
    page.getByRole('heading', { level: 1, name: renamed }),
  ).toBeVisible();
});
