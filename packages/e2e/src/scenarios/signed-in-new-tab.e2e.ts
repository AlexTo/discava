/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { PORTALS } from '../helpers/portals.js';
import { screenshot } from '../helpers/screenshots.js';
import { expect, test } from '../helpers/test.js';
import { newUser, signIn } from '../helpers/users.js';

// The sign-in is kept in localStorage, not the per-tab sessionStorage, so a
// page opened in a new tab (a middle-click, a link in an email) is signed in
// too, rather than showing "Sign in" (#1811).
test('a student who signed in in one tab is signed in on a public page opened in a new tab', async ({
  page,
}) => {
  await page.goto(`${PORTALS.student}/my-learning`);
  await signIn(page, newUser('Nia', ['student']));

  const newTab = await page.context().newPage();
  await newTab.goto(PORTALS.student);

  await expect(
    newTab.getByRole('button', { name: 'Open user menu' }),
  ).toBeVisible();
  await expect(
    newTab.getByRole('link', { name: 'Sign in', exact: true }),
  ).toHaveCount(0);
  await screenshot(newTab, 'home page in a new tab, signed in');
});
