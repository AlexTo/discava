/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  apiUserFor,
  createUploadAssignmentCourse,
  openSubmissionReview,
  openSubmissions,
  requestResubmission,
  uploadSubmissionFile,
} from '../helpers/assignment.js';
import { expectImageLoaded, solidPng } from '../helpers/images.js';
import { PORTALS } from '../helpers/portals.js';
import { screenshot } from '../helpers/screenshots.js';
import { expect, test } from '../helpers/test.js';
import { newUser, signIn, uniqueName } from '../helpers/users.js';

// A same-named resubmission stores a new file: the review page, which
// refetches the submission when its tab regains focus, must preview the new
// version, not the first.
test('the submission preview follows a same-named resubmission', async ({
  browser,
  page,
}) => {
  const ASSIGNMENT = 'Essay';
  const ivy = newUser('Ivy', ['instructor']);
  const sam = newUser('Sam', ['student']);
  const instructor = await apiUserFor(ivy);
  const samApi = await apiUserFor(sam);
  const ref = await createUploadAssignmentCourse(instructor, {
    courseTitle: uniqueName('E2E preview course'),
    assignmentTitle: ASSIGNMENT,
    maxPoints: 20,
  });
  // Sam signs in once so their record exists.
  const studentPage = await (await browser.newContext()).newPage();
  await studentPage.goto(`${PORTALS.student}/my-learning`);
  await signIn(studentPage, sam);
  await samApi.core.course.enrol.mutate({ courseId: ref.courseId });
  await samApi.core.assignment.submit.mutate(
    await uploadSubmissionFile(samApi, ref, 'essay.png', solidPng(300, 200)),
  );

  await page.goto(`${PORTALS.instructor}/my-courses`);
  await signIn(page, ivy);
  await openSubmissions(page, ref, ASSIGNMENT);
  await openSubmissionReview(page, 'Sam');
  const preview = page.getByRole('img', { name: /Preview of essay\.png/ });
  await expectImageLoaded(preview, 300);
  await expect(page.getByText('Version 1')).toBeVisible();
  await screenshot(page, 'preview of version 1');

  await requestResubmission(page, 'Please send a taller picture');
  await samApi.core.assignment.submit.mutate(
    await uploadSubmissionFile(samApi, ref, 'essay.png', solidPng(300, 240)),
  );

  // The tab regains focus: the page refetches the submission.
  // React Query listens for visibilitychange on the window.
  await page.evaluate(() =>
    window.dispatchEvent(new Event('visibilitychange')),
  );
  await expect(page.getByText('Version 2')).toBeVisible();
  await expect
    .poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalHeight))
    .toBe(240);
  await screenshot(page, 'preview of version 2');
});
