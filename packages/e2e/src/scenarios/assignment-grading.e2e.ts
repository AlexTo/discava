/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { readFile } from 'node:fs/promises';
import { apiUser } from '../helpers/api.js';
import {
  apiUserFor,
  assignmentItem,
  chooseSubmissionFile,
  createUploadAssignmentCourse,
  editGrade,
  fillGrade,
  openLesson,
  openSubmissionReview,
  openSubmissions,
  requestResubmission,
  returnSubmission,
  submissionRowNames,
  uploadSubmissionFile,
} from '../helpers/assignment.js';
import { WORKSHEET_PDF } from '../helpers/files.js';
import { emailsFor } from '../helpers/notification.js';
import { PORTALS } from '../helpers/portals.js';
import { waitForQueuesToDrain } from '../helpers/router.js';
import { screenshot } from '../helpers/screenshots.js';
import { expect, test } from '../helpers/test.js';
import { newUser, signIn, uniqueName } from '../helpers/users.js';

// Grading uploaded work (#102): the instructor finds the waiting work oldest
// first, previews it, asks for a resubmission, returns it with points and
// feedback and amends the grade, and the student is told each time.
test('an instructor reviews, returns and amends submitted work', async ({
  browser,
  page,
}) => {
  const ASSIGNMENT = 'Essay';
  const ivy = newUser('Ivy', ['instructor']);
  const sam = newUser('Sam', ['student']);
  const instructor = await apiUserFor(ivy);
  const samApi = await apiUserFor(sam);
  const tess = await apiUser('Tess', ['student']);
  const ref = await createUploadAssignmentCourse(instructor, {
    courseTitle: uniqueName('E2E grading course'),
    assignmentTitle: ASSIGNMENT,
    maxPoints: 20,
  });

  // Sam signs in once so their record exists, then submits a PDF; Tess, who
  // submitted a docx earlier, has waited longer.
  const studentContext = await browser.newContext();
  const studentPage = await studentContext.newPage();
  await studentPage.goto(`${PORTALS.student}/my-learning`);
  await signIn(studentPage, sam);
  for (const student of [tess, samApi]) {
    await student.core.course.enrol.mutate({ courseId: ref.courseId });
  }
  await tess.core.assignment.submit.mutate(
    await uploadSubmissionFile(tess, ref, 'essay.docx', Buffer.from('docx')),
  );
  await samApi.core.assignment.submit.mutate(
    await uploadSubmissionFile(
      samApi,
      ref,
      'essay.pdf',
      await readFile(WORKSHEET_PDF),
    ),
  );

  await test.step('the list shows both waiting, oldest first', async () => {
    await page.goto(`${PORTALS.instructor}/my-courses`);
    await signIn(page, ivy);
    await openSubmissions(page, ref, ASSIGNMENT);
    await expect(submissionRowNames(page)).toHaveText([/Tess/, /Sam/]);
    await expect(page.getByText('Waiting 2')).toBeVisible();
    await screenshot(page, 'submissions list');
  });

  await test.step('a docx offers Download, a PDF previews', async () => {
    await openSubmissionReview(page, 'Tess');
    await expect(page.getByText('essay.docx')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download' })).toBeVisible();
    await expect(page.locator('.react-pdf__Page')).toHaveCount(0);
    await page.goBack();

    await openSubmissionReview(page, 'Sam');
    await expect(page.locator('.react-pdf__Page canvas')).toBeVisible({
      timeout: 30_000,
    });
    // The canvas only: no text layer printing the page's text again.
    await expect(page.locator('.react-pdf__Page__textContent')).toHaveCount(0);
    await screenshot(page, 'pdf preview and grading form');
    // The portal's en-AU medium date and short time, with no seconds.
    await expect(page.getByText(/^Submitted /)).toHaveText(
      /^Submitted \d{1,2} \w{3} \d{4}, \d{1,2}:\d{2}\s(am|pm)$/,
    );
    await screenshot(page, 'submitted time without seconds');
  });

  await test.step('a resubmission is requested', async () => {
    await requestResubmission(page, 'Please add your sources');
    // The status region says what happened, not that a grade was returned (#1684).
    await expect(
      page.getByRole('status').filter({ hasText: 'Resubmission requested' }),
    ).toBeVisible();
    await expect(page.getByText('Grade returned')).toHaveCount(0);
    await screenshot(page, 'resubmission requested');
    await screenshot(page, 'status announces the resubmission request');

    // The notification is delivered through a queue.
    await waitForQueuesToDrain();
    await openLesson(studentPage, ref);
    const item = assignmentItem(studentPage, ASSIGNMENT);
    await expect(
      item.getByText('Your instructor asked you to resubmit'),
    ).toBeVisible();
    await expect(item.getByText('Please add your sources')).toBeVisible();
    await expect(item.getByLabel('Choose file')).toBeAttached();
    await screenshot(studentPage, 'student sees the resubmission request');
    await studentPage
      .getByRole('button', { name: /^Notifications, \d+ unread/ })
      .click();
    await expect(
      studentPage.getByText(`Resubmission requested: "${ASSIGNMENT}"`),
    ).toBeVisible();
    // An item is a link, so it can be opened in a new tab.
    await expect(
      studentPage.getByRole('link', {
        name: new RegExp(`Resubmission requested: "${ASSIGNMENT}"`),
      }),
    ).toHaveAttribute('href', /.+/);
    await screenshot(studentPage, 'notification bell items are links');
    // Opened in a new tab, the item is read; the list stays open and says so.
    const bellItem = studentPage.getByRole('link', {
      name: new RegExp(`Resubmission requested: "${ASSIGNMENT}"`),
    });
    const [newTab] = await Promise.all([
      studentPage.context().waitForEvent('page'),
      bellItem.click({ modifiers: ['ControlOrMeta'] }),
    ]);
    await expect(bellItem).toBeVisible();
    await expect(bellItem).not.toHaveText(/Unread:/);
    await screenshot(
      studentPage,
      'notification opened in a new tab reads as read',
    );
    await newTab.close();
    await studentPage.keyboard.press('Escape');
  });

  await test.step('the student resubmits and the work waits again at version 2', async () => {
    await studentPage.reload();
    const form = assignmentItem(studentPage, ASSIGNMENT);
    // Submit is not disabled: with no file it says what is missing and
    // focuses Choose file.
    await form.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(form.getByText('Choose a file to submit')).toBeVisible();
    await expect(
      form.locator('button').filter({ hasText: 'Choose file' }),
    ).toBeFocused();
    await chooseSubmissionFile(studentPage, ASSIGNMENT, {
      name: 'essay-v2.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('second draft'),
    });
    // Remove takes itself away with the file, so focus moves to Choose file.
    await form.getByRole('button', { name: 'Remove essay-v2.txt' }).click();
    await expect(
      form.locator('button').filter({ hasText: 'Choose file' }),
    ).toBeFocused();
    await chooseSubmissionFile(studentPage, ASSIGNMENT, {
      name: 'essay-v2.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('second draft'),
    });
    await assignmentItem(studentPage, ASSIGNMENT)
      .getByRole('button', { name: 'Submit', exact: true })
      .click();
    await expect(
      assignmentItem(studentPage, ASSIGNMENT).getByText('Version 2'),
    ).toBeVisible({ timeout: 30_000 });
    // Submit went with the form; focus is on what replaced it.
    await expect(
      studentPage.getByRole('button', { name: 'Resubmit' }),
    ).toBeFocused();
    await screenshot(studentPage, 'student after resubmitting');

    await openSubmissions(page, ref, ASSIGNMENT);
    const row = page.getByRole('row', { name: /Sam/ });
    await expect(row).toContainText('Waiting');
    await expect(row).toContainText('2');
  });

  await test.step('returning gives the student the grade, a notification and an email', async () => {
    await openSubmissionReview(page, 'Sam');
    await fillGrade(page, 17, 'Good work');
    await screenshot(page, 'return form filled in');
    await returnSubmission(page, 17, 'Good work');

    await waitForQueuesToDrain();
    await studentPage.reload();
    const item = assignmentItem(studentPage, ASSIGNMENT);
    await expect(item.getByText(/17 \/ 20/)).toBeVisible();
    await expect(item.getByText('Good work')).toBeVisible();
    await expect(item.getByRole('button', { name: 'Resubmit' })).toHaveCount(0);
    await screenshot(studentPage, 'student sees the returned grade');
    await studentPage
      .getByRole('button', { name: /^Notifications, \d+ unread/ })
      .click();
    await expect(
      studentPage.getByText(`Your assignment "${ASSIGNMENT}" was returned`),
    ).toBeVisible();
    await expect
      .poll(async () => (await emailsFor(sam.email, 'was returned')).length)
      .toBe(1);
  });

  await test.step('Edit grade starts from the grade just returned', async () => {
    await page.getByRole('button', { name: 'Edit grade' }).click();
    await expect(page.getByLabel('Points')).toHaveValue('17');
    await screenshot(page, 'edit grade starts from the returned grade');
    await page.getByRole('button', { name: 'Cancel' }).click();
  });

  await test.step('viewing a returned submission leaves no draft behind', async () => {
    await page.reload();
    await expect(
      page.getByRole('button', { name: 'Edit grade' }),
    ).toBeVisible();
    // Past the form's 400 ms draft delay, with nothing typed.
    await page.waitForTimeout(1000);
    await page.reload();
    await expect(
      page.getByRole('button', { name: 'Edit grade' }),
    ).toBeVisible();
    await screenshot(page, 'returned submission opens on the summary');
  });

  await test.step('editing the grade notifies the student again', async () => {
    await editGrade(page, 18);

    await waitForQueuesToDrain();
    await studentPage.reload();
    await expect(
      assignmentItem(studentPage, ASSIGNMENT).getByText(/18 \/ 20/),
    ).toBeVisible();
    await studentPage
      .getByRole('button', { name: /^Notifications, \d+ unread/ })
      .click();
    await expect(
      studentPage.getByText(`Your grade for "${ASSIGNMENT}" was updated`),
    ).toBeVisible();
  });

  await test.step('points over the maximum are refused', async () => {
    await page.getByRole('button', { name: 'Edit grade' }).click();
    await page.getByLabel('Points').fill('25');
    await page.getByRole('button', { name: 'Save grade' }).click();
    const points = page.getByLabel('Points');
    await expect(
      page.getByText('Points must be between 0 and 20'),
    ).toBeVisible();
    await expect(points).toBeFocused();
    await expect(points).toHaveAttribute('aria-invalid', 'true');
  });

  await studentContext.close();
});

// A submitted file that isn't a valid PDF (#1682) must not take down the
// review page: the preview says so and the rest of the page still works.
test('a submitted file that is not a valid PDF still leaves the review page usable', async ({
  page,
}) => {
  const ASSIGNMENT = 'Broken';
  const ivy = newUser('Ivy', ['instructor']);
  const instructor = await apiUserFor(ivy);
  const student = await apiUser('Bea', ['student']);
  const ref = await createUploadAssignmentCourse(instructor, {
    courseTitle: uniqueName('E2E corrupt pdf course'),
    assignmentTitle: ASSIGNMENT,
  });
  await student.core.course.enrol.mutate({ courseId: ref.courseId });
  await student.core.assignment.submit.mutate(
    await uploadSubmissionFile(
      student,
      ref,
      'broken.pdf',
      Buffer.from('%PDF-1.4 this is not a pdf'),
    ),
  );

  await page.goto(`${PORTALS.instructor}/my-courses`);
  await signIn(page, ivy);
  await openSubmissions(page, ref, ASSIGNMENT);
  await openSubmissionReview(page, 'Bea');
  await expect(page.getByText("This file can't be previewed")).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByRole('button', { name: 'Download' })).toBeEnabled();
  await expect(page.getByLabel('Points')).toBeVisible();
  await screenshot(page, 'corrupt pdf falls back to the download');
});

// The instructors are told of new work once per assignment per day (#102),
// and the list leads with the work that has waited longest.
test('instructors get one notice a day for an assignment, and its link opens the list', async ({
  page,
}) => {
  const ASSIGNMENT = 'Report';
  const ivy = newUser('Ivy', ['instructor']);
  const instructor = await apiUserFor(ivy);
  const students = [
    await apiUser('Ann', ['student']),
    await apiUser('Ben', ['student']),
    await apiUser('Cat', ['student']),
  ];
  const ref = await createUploadAssignmentCourse(instructor, {
    courseTitle: uniqueName('E2E notice course'),
    assignmentTitle: ASSIGNMENT,
  });

  for (const [index, student] of students.entries()) {
    await student.core.course.enrol.mutate({ courseId: ref.courseId });
    await student.core.assignment.submit.mutate(
      await uploadSubmissionFile(
        student,
        ref,
        `report-${index}.txt`,
        Buffer.from(`report ${index}`),
      ),
    );
  }

  const noticeTitle = `New submissions to "${ASSIGNMENT}"`;
  await test.step('the instructor has exactly one notification for the three submissions', async () => {
    const { items } = await instructor.core.notification.list.query({});
    expect(items.filter(({ title }) => title === noticeTitle)).toHaveLength(1);
  });

  await test.step('it opens the assignment’s submissions, oldest first with the time waited', async () => {
    await page.goto(`${PORTALS.instructor}/my-courses`);
    await signIn(page, ivy);
    await page
      .getByRole('button', { name: /^Notifications, \d+ unread/ })
      .click();
    await page.getByText(noticeTitle).click();
    await expect(page).toHaveURL(
      new RegExp(`/assignments/${ref.contentItemId}/submissions`),
    );
    await expect(submissionRowNames(page)).toHaveText([/Ann/, /Ben/, /Cat/]);
    await expect(page.getByText('Waiting 3')).toBeVisible();
    await screenshot(page, 'three submissions, longest waiting first');
  });
});
