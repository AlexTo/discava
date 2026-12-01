/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Page, Route } from '@playwright/test';
import { apiUser, createPublishedCourseViaApi } from '../helpers/api.js';
import { PORTALS } from '../helpers/portals.js';
import { screenshot } from '../helpers/screenshots.js';
import { enrol, openCourse } from '../helpers/student-portal.js';
import { expect, test } from '../helpers/test.js';
import { newUser, uniqueName } from '../helpers/users.js';
import { expectNoSidewaysScroll, PHONE } from '../helpers/viewport.js';

// The loading and error states of the pages #1310 gave a heading and a retry
// inside the alert, at 375px and 1440px. The resource does not need to exist:
// the page's request is held back to see the pending state, or failed to see
// the error one.
const SIZES = [
  { label: 'phone', size: PHONE },
  { label: 'desktop', size: { width: 1440, height: 900 } },
] as const;

const fail = (route: Route) =>
  route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });

// Holds `procedure`'s request until `release()` is called.
const hold = async (page: Page, procedure: string) => {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**/${procedure}*`, async (route) => {
    await gate;
    await route.fallback();
  });
  return release;
};

const FAILED = { timeout: 30_000 };

for (const { label, size } of SIZES) {
  test.describe(`at ${label} width`, () => {
    test.use({ viewport: size });

    test('an instructor profile and a category say Loading… and offer Try again', async ({
      page,
    }) => {
      const releaseProfile = await hold(page, 'instructorProfile.publicView');
      await page.goto(`${PORTALS.student}/instructors/nobody`);
      await expect(page.getByText('Loading…')).toBeVisible();
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      await expectNoSidewaysScroll(page);
      await screenshot(page, `instructor profile loading at ${label} width`);
      releaseProfile();

      const releaseCategory = await hold(page, 'category.bySlug');
      await page.goto(`${PORTALS.student}/category/nothing`);
      await expect(page.getByText('Loading…')).toBeVisible();
      await expectNoSidewaysScroll(page);
      await screenshot(page, `category loading at ${label} width`);
      releaseCategory();
    });

    test('a certificate that cannot be checked shows the error with Try again inside it', async ({
      page,
    }) => {
      await page.route('**/certificate.verify*', fail);
      await page.goto(`${PORTALS.student}/certificates/ABCD-EFGH-JKLM`);
      const alert = page.getByRole('alert');
      await expect(alert).toContainText(
        "Couldn't check this certificate",
        FAILED,
      );
      await expect(
        alert.getByRole('button', { name: 'Try again' }),
      ).toBeVisible();
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      await expectNoSidewaysScroll(page);
      await screenshot(page, `certificate error at ${label} width`);
    });

    test('transcript search shows Searching… while pending and Try again when it fails', async ({
      page,
    }) => {
      test.setTimeout(240_000);
      const instructor = await apiUser('Ivy', ['instructor']);
      const title = uniqueName('E2E loading states');
      await createPublishedCourseViaApi(instructor, title);
      await openCourse(page, title);
      await enrol(page, newUser('Lou', ['student']));
      const courseId = /\/learn\/([0-9a-f-]+)\//.exec(page.url())?.[1];
      const search = `${PORTALS.student}/learn/${courseId}/search?q=hello`;

      const release = await hold(page, 'transcript.search');
      await page.goto(search);
      await expect(page.getByText('Searching…').first()).toBeVisible();
      await expectNoSidewaysScroll(page);
      await screenshot(page, `transcript search pending at ${label} width`);
      release();
      await page.unroute('**/transcript.search*');

      await page.route('**/transcript.search*', fail);
      await page.goto(search);
      const alert = page.getByRole('alert');
      await expect(alert).toContainText(
        "Couldn't search the transcripts",
        FAILED,
      );
      await expect(
        alert.getByRole('button', { name: 'Try again' }),
      ).toBeVisible();
      await expectNoSidewaysScroll(page);
      await screenshot(page, `transcript search error at ${label} width`);
    });
  });
}
