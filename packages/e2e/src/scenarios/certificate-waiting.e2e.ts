/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { apiUser, createPublishedCourseViaApi } from '../helpers/api.js';
import { screenshot } from '../helpers/screenshots.js';
import { enrol, openCourse } from '../helpers/student-portal.js';
import { expect, test } from '../helpers/test.js';
import { newUser, uniqueName } from '../helpers/users.js';

// Marks every certificate-requirements answer in a tRPC response as "all met,
// no certificate yet", whatever the transport wraps it in.
const stillPreparing = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(stillPreparing);
  }
  if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    if ('allMet' in object && 'certificate' in object) {
      return {
        ...object,
        certificatesEnabled: true,
        allMet: true,
        certificate: null,
      };
    }
    return Object.fromEntries(
      Object.entries(object).map(([key, inner]) => [
        key,
        stillPreparing(inner),
      ]),
    );
  }
  return value;
};

// A certificate that is not issued within a minute of the last requirement
// being met: the course home stops promising it and offers Check again. The
// real flow issues it in seconds, so the answer is held at "all met, none
// issued" and the page's clock moves past the polling window.
test('a certificate that is not issued says so and offers Check again', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const title = uniqueName('E2E certificate waiting');
  const instructor = await apiUser('Ivy', ['instructor']);
  await createPublishedCourseViaApi(instructor, title);
  await openCourse(page, title);
  await enrol(page, newUser('Gia', ['student']));
  const home = page.url();

  await page.route('**/certificate.requirements*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: JSON.stringify(stillPreparing(await response.json())),
    });
  });
  await page.clock.install();
  await page.goto(home);
  await expect(
    page.getByText('Your certificate is being prepared.'),
  ).toBeVisible();

  await page.clock.fastForward(61_000);
  await expect(
    page.getByText(/Your certificate is taking longer than expected/),
  ).toBeVisible();
  await screenshot(page, 'certificate taking longer than expected');

  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(page.getByRole('button', { name: 'Check again' })).toBeFocused();
});
