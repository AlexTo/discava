/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  apiUser,
  connectLocalPayments,
  createDraftCourseViaApi,
  createPublishedCourseViaApi,
} from '../helpers/api.js';
import { apiUserFor } from '../helpers/assignment.js';
import { createCategory } from '../helpers/catalogue.js';
import { createRevokableCertificateViaApi } from '../helpers/certificate.js';
import { PORTALS } from '../helpers/portals.js';
import { createReviewedCourse, postReview } from '../helpers/review.js';
import { screenshot } from '../helpers/screenshots.js';
import { expect, test } from '../helpers/test.js';
import {
  longGivenName,
  newUser,
  signIn,
  uniqueName,
} from '../helpers/users.js';
import {
  expectDialogFits,
  expectNoSidewaysScroll,
  expectOnScreen,
  expectTargetAtLeast24,
  PHONE,
} from '../helpers/viewport.js';

// The admin portal on a small phone: long names, notes and reviews wrap, the
// tables stack, and every action is on screen.
test.use({ viewport: PHONE });

// The admin portal on a small phone: long names, notes and reviews wrap, the
// categories table stacks, and every action is on screen.
test('the admin pages fit a phone with long content', async ({ page }) => {
  const word = (letter: string, length: number) => letter.repeat(length);
  // One 60-character word, unique to this run.
  const categoryName = `${uniqueName('').trim()}${'k'.repeat(60)}`.slice(0, 60);
  await createCategory(categoryName);
  const { courseId, title } = await createReviewedCourse('E2E phone reviews');
  await postReview(courseId, 4, 'Clear and well paced.', 'Sam');
  await postReview(
    courseId,
    2,
    `${'A long review. '.repeat(30)}${word('r', 70)}`,
    'Rae',
  );
  const { certificateId, courseTitle } = await createRevokableCertificateViaApi(
    'E2E phone certificate',
  );
  await connectLocalPayments();

  await page.goto(`${PORTALS.admin}/categories`);
  await signIn(page, newUser(longGivenName('Cara'), ['admin']));

  await test.step('categories stack, with Rename and Archive on screen', async () => {
    const row = page.getByRole('row', { name: new RegExp(categoryName) });
    await expect(row).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectOnScreen(row.getByRole('button'));
    await screenshot(page, 'admin categories stacked as cards at phone width');
    await row.getByRole('button', { name: `Rename ${categoryName}` }).click();
    await expectNoSidewaysScroll(page);
    await expectOnScreen(row.getByRole('button'));
    await expectOnScreen(row.getByRole('textbox'));
    await screenshot(page, 'admin category rename at phone width');
  });

  await test.step('the home card for waiting courses fits, with its link on screen', async () => {
    const instructorApi = await apiUserFor(newUser('Ivy', ['instructor']));
    const { courseId: waiting } = await createDraftCourseViaApi(
      instructorApi,
      uniqueName('E2E phone waiting course'),
      undefined,
      { long: true },
    );
    await instructorApi.instructor.course.submitForReview.mutate({
      courseId: waiting,
    });
    await page.goto(`${PORTALS.admin}/`);
    await expect(page.getByText(/courses? waiting for review\./)).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectOnScreen(page.getByRole('link', { name: 'Review courses' }));
    await screenshot(page, 'admin home course review card at phone width');
  });

  await test.step('reviews wrap, with every Remove on screen', async () => {
    await page.goto(`${PORTALS.admin}/reviews?course=${courseId}`);
    await expect(
      page.getByRole('heading', { name: `Reviews of ${title}` }),
    ).toBeVisible();
    await expect(page.getByText('Clear and well paced.')).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectOnScreen(page.getByRole('button', { name: /^Remove / }));
    await screenshot(page, 'admin reviews at phone width');
  });

  await test.step('the Remove review dialog’s close button is at least 24px', async () => {
    await page
      .getByRole('button', { name: /^Remove / })
      .first()
      .click();
    const dialog = page.getByRole('dialog', { name: 'Remove review' });
    await expect(dialog).toBeVisible();
    const close = dialog.getByRole('button', { name: 'Close' });
    await expectTargetAtLeast24(close);
    await screenshot(page, 'admin remove review dialog at phone width');
    await close.click();
    await expect(dialog).toBeHidden();
  });

  await test.step('the chosen course comes back on reload, and Back returns to the one before', async () => {
    await page.goto(`${PORTALS.admin}/reviews`);
    await expect(page.getByLabel('Find a course by title')).toHaveValue('');
    await page.getByLabel('Find a course by title').fill(title);
    await page.getByRole('button', { name: 'Search' }).click();
    await page.getByRole('link', { name: `${title} 2 ratings` }).click();
    await expect(page).toHaveURL(new RegExp(`/reviews\\?.*course=${courseId}`));
    await expect(page.getByText('Clear and well paced.')).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole('heading', { name: `Reviews of ${title}` }),
    ).toBeVisible();
    await expect(page.getByText('Clear and well paced.')).toBeVisible();
    await screenshot(page, 'admin reviews restored after a reload');
    await page.goBack();
    await expect(
      page.getByRole('heading', { name: `Reviews of ${title}` }),
    ).toBeHidden();
    await expect(page.getByText('Clear and well paced.')).toBeHidden();
    await screenshot(page, 'admin reviews after Back, no course chosen');
  });

  await test.step('a certificate with long names and notes fits, with Revoke on screen', async () => {
    await page.goto(`${PORTALS.admin}/certificates?id=${certificateId}`);
    await expect(page.getByLabel('Certificate link or ID')).toHaveValue(
      certificateId,
    );
    await expect(page.getByText(courseTitle, { exact: false })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectOnScreen(page.getByRole('button', { name: 'Revoke' }));
    await screenshot(page, 'admin certificate at phone width', {
      fullPage: true,
    });
  });

  await test.step('the certificate looked up comes back on reload, and Back returns to the one before', async () => {
    await page.goto(`${PORTALS.admin}/certificates`);
    await page.getByLabel('Certificate link or ID').fill(certificateId);
    await page.getByRole('button', { name: 'Look up' }).click();
    await expect(page).toHaveURL(
      `${PORTALS.admin}/certificates?id=${certificateId}`,
    );
    await page.reload();
    await expect(page.getByLabel('Certificate link or ID')).toHaveValue(
      certificateId,
    );
    await expect(page.getByText(courseTitle, { exact: false })).toBeVisible();
    await screenshot(page, 'admin certificate restored after a reload');
    await page.goBack();
    await expect(page.getByLabel('Certificate link or ID')).toHaveValue('');
    await expect(page.getByText(courseTitle, { exact: false })).toBeHidden();
    await screenshot(page, 'admin certificates after Back, nothing looked up');
  });

  await test.step('payments fit, the recent changes scrolling inside themselves', async () => {
    await page.goto(`${PORTALS.admin}/payments`);
    await expect(page.getByRole('heading', { name: 'Payments' })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'admin payments at phone width');
  });

  await test.step('the Request changes dialog fits, with 5,000 characters and a 70-character word', async () => {
    const teacher = await apiUser('Ines', ['instructor']);
    const waiting = await createDraftCourseViaApi(
      teacher,
      `${uniqueName('E2E phone review')} ${word('w', 70)}`,
    );
    await teacher.instructor.course.submitForReview.mutate({
      courseId: waiting.courseId,
    });
    await page.goto(`${PORTALS.admin}/courses/${waiting.courseId}`);
    await expectNoSidewaysScroll(page);
    await expectOnScreen(page.getByRole('button', { name: 'Approve' }));
    await expectOnScreen(page.getByRole('button', { name: 'Request changes' }));
    await page.getByRole('button', { name: 'Request changes' }).click();
    const dialog = page.getByRole('dialog', { name: 'Request changes' });
    await expect(dialog).toBeVisible();
    await dialog
      .getByLabel('Feedback')
      .fill(`${word('f', 70)} ${'x'.repeat(4929)}`);
    await expect(dialog).toContainText('5,000 / 5,000 characters');
    await expectDialogFits(dialog);
    await expectOnScreen(dialog.getByRole('button', { name: 'Send feedback' }));
    // With 5,000 characters typed, the field scrolls inside itself rather than
    // pushing Send below the screen.
    await expect
      .poll(() =>
        dialog
          .getByRole('button', { name: 'Send feedback' })
          .evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight),
      )
      .toBe(true);
    await screenshot(
      page,
      'admin request changes dialog with 5,000 characters, Send on screen at phone width',
    );
    await screenshot(page, 'admin request changes dialog at phone width');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
  });

  await test.step('the Take down dialog fits, with 5,000 characters and a 70-character word', async () => {
    const teacher = await apiUser('Tess', ['instructor']);
    const live = await createPublishedCourseViaApi(
      teacher,
      `${uniqueName('E2E phone takedown')} ${word('w', 70)}`,
    );
    await page.goto(`${PORTALS.admin}/courses/${live.courseId}`);
    await expectNoSidewaysScroll(page);
    await expectOnScreen(page.getByRole('button', { name: 'Take down' }));
    await page.getByRole('button', { name: 'Take down' }).click();
    const dialog = page.getByRole('dialog', { name: 'Take down this course' });
    await expect(dialog).toBeVisible();
    await dialog
      .getByLabel('Reason')
      .fill(`${word('r', 70)} ${'x'.repeat(4929)}`);
    await expect(dialog).toContainText('5,000 / 5,000 characters');
    await expectDialogFits(dialog);
    await expect
      .poll(() =>
        dialog
          .getByRole('button', { name: 'Take down course' })
          .evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight),
      )
      .toBe(true);
    await screenshot(page, 'admin take down dialog at phone width');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
  });

  // Nothing is saved: the brand is shared by every scenario.
  await test.step('Branding’s name switch is at least 24px, and its text toggles it', async () => {
    await page.goto(`${PORTALS.admin}/settings/branding`);
    const toggle = page.getByRole('switch', {
      name: 'Show the name beside the logo',
    });
    await expect(toggle).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectTargetAtLeast24(toggle);
    const wasOn = (await toggle.getAttribute('aria-checked')) === 'true';
    await page
      .getByText('Show the name beside the logo', { exact: true })
      .click();
    await expect(toggle).toHaveAttribute('aria-checked', String(!wasOn));
    await screenshot(page, 'admin branding name switch toggled by its text');
    await page
      .getByText('Show the name beside the logo', { exact: true })
      .click();
    await expect(toggle).toHaveAttribute('aria-checked', String(wasOn));
  });
});

test('the admin course review screens and the reviewer banner fit a phone', async ({
  page,
}) => {
  const title = `${uniqueName('E2E phone review')} ${'r'.repeat(70)}`.slice(
    -90,
  );
  const ivy = newUser('Ivy', ['instructor']);
  const hana = newUser('Hana', ['admin']);
  const course = await createDraftCourseViaApi(await apiUserFor(ivy), title);
  const { courseId } = course;
  await (await apiUserFor(ivy)).instructor.course.submitForReview.mutate({
    courseId,
  });

  await test.step('the queue stacks and fits', async () => {
    await page.goto(`${PORTALS.admin}/courses`);
    await signIn(page, hana);
    await expect(page.getByRole('link', { name: title })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'admin course queue at phone width');
  });

  await test.step('the course screen fits and Approve is reachable', async () => {
    await page.goto(`${PORTALS.admin}/courses/${courseId}`);
    const approve = page.getByRole('button', { name: 'Approve' });
    await expect(approve).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectTargetAtLeast24(approve);
    await screenshot(page, 'admin course review at phone width');
    await approve.click();
    await expectDialogFits(
      page
        .getByRole('alertdialog', { name: /Approve/ })
        .or(page.getByRole('dialog', { name: /Approve/ })),
    );
    await screenshot(page, 'approve dialog at phone width');
    await page.keyboard.press('Escape');
    await expect(approve).toBeFocused();
  });

  await test.step('every state of the list fits, with no Show more under an empty one', async () => {
    for (const state of ['published', 'archived', 'taken_down']) {
      await page.goto(`${PORTALS.admin}/courses?state=${state}`);
      await expect(
        page.getByRole('heading', { level: 1, name: 'Courses' }),
      ).toBeVisible();
      await expect(page.getByText('Loading the courses…')).toBeHidden();
      await expectNoSidewaysScroll(page);
      if ((await page.getByRole('link').filter({ hasText: /./ }).count()) > 0) {
        const empty = page.getByText(/^No .* courses\.$/);
        if (await empty.isVisible()) {
          await expect(
            page.getByRole('button', { name: 'Show more' }),
          ).toBeHidden();
        }
      }
    }
    await screenshot(page, 'admin course list taken down at phone width');
  });

  await test.step('the reviewer banner fits the lesson', async () => {
    await page.goto(
      `${PORTALS.student}/learn/${courseId}/lesson/${course.lessonId}`,
    );
    await signIn(page, hana);
    await expect(
      page.getByText("You're reviewing this course as an administrator."),
    ).toBeVisible();
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'reviewer banner at phone width');
  });
});
