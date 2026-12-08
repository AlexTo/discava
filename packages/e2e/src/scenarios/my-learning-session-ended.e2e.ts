/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { PORTALS } from '../helpers/portals.js';
import { screenshot } from '../helpers/screenshots.js';
import { expect, test } from '../helpers/test.js';
import { newUser, signIn } from '../helpers/users.js';

// API Gateway itself refuses a request whose access token has expired, with
// its own body rather than tRPC's (#1698). My Learning says the session has
// ended straight away, rather than "Unable to transform response from
// server" after three retries.
test('My Learning says the session has ended when API Gateway refuses the token', async ({
  page,
}) => {
  let refused = 0;
  await page.route('**/course.myEnrolments*', async (route) => {
    refused += 1;
    await route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: '{"message":"Unauthorized"}',
    });
  });

  await page.goto(`${PORTALS.student}/my-learning`);
  await signIn(page, newUser('Sia', ['student']));

  const alert = page.getByRole('alert');
  await expect(alert).toContainText("Couldn't load your courses", {
    timeout: 30_000,
  });
  await expect(alert).toContainText(
    'Your session has ended. Sign in again to carry on.',
  );
  await expect(alert).not.toContainText('Unable to transform response');
  // Not retried: the first refusal is the only request the page made for it.
  expect(refused).toBe(1);
  await screenshot(page, 'my learning when the session has ended');
});
