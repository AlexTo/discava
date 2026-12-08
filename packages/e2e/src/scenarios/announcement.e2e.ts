/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  announcementNotifications,
  dropEnrolment,
} from '../helpers/announcement.js';
import { apiUser, createPublishedCourseViaApi } from '../helpers/api.js';
import {
  addLesson,
  addModule,
  addTextItem,
  createCourse,
  publishCourse,
} from '../helpers/instructor-portal.js';
import { PORTALS } from '../helpers/portals.js';
import { waitForQueuesToDrain } from '../helpers/router.js';
import { screenshot } from '../helpers/screenshots.js';
import { enrol, openCourse } from '../helpers/student-portal.js';
import { expect, test } from '../helpers/test.js';
import { newUser, signIn, uniqueName } from '../helpers/users.js';

// An announcement from post to delete (#447): the instructor posts it in the
// portal, the enrolled students read it in the course home, and neither the
// student who dropped nor another course's can.
test('an announcement is posted, read by the enrolled students, edited and deleted', async ({
  browser,
  page,
}) => {
  const course = uniqueName('E2E announcement');
  const title = uniqueName('Welcome');
  const quiet = await apiUser('Quin', ['instructor']);
  const otherCourse = await createPublishedCourseViaApi(
    quiet,
    uniqueName('E2E other course'),
  );

  await page.goto(`${PORTALS.instructor}/my-courses`);
  await signIn(page, newUser('Ivy', ['instructor']));
  await createCourse(page, {
    title: course,
    summary: 'A course whose announcement the end-to-end test follows.',
  });
  // Create is never disabled for an empty form: submitting says what is
  // missing and focuses the field.
  await page.getByRole('button', { name: 'New module' }).click();
  const moduleDialog = page.getByRole('dialog', { name: 'New module' });
  await moduleDialog.getByRole('button', { name: 'Create module' }).click();
  await expect(
    moduleDialog.getByText('Module title is required'),
  ).toBeVisible();
  await expect(moduleDialog.getByLabel('Module title')).toBeFocused();
  await expect(
    moduleDialog.getByRole('button', { name: 'Create module' }),
  ).toBeEnabled();
  await screenshot(page, 'the new module dialog after an empty submit');
  await moduleDialog.getByRole('button', { name: 'Cancel' }).click();
  await addModule(page, 'Module one');
  await addLesson(page, 'Lesson one');
  await addTextItem(page, { title: 'Reading', body: 'Text.' });
  await publishCourse(page);
  const courseId = /my-courses\/([0-9a-f-]+)/.exec(page.url())?.[1] ?? '';
  expect(courseId).not.toBe('');

  // Three students: one in the browser, one through the API, and one who
  // enrols and then drops. A fourth is only in another course.
  const studentPage = await (await browser.newContext()).newPage();
  await openCourse(studentPage, course);
  await enrol(studentPage, newUser('Sam', ['student']));
  const enrolled = await apiUser('Sue', ['student']);
  await enrolled.core.course.enrol.mutate({ courseId });
  const dropped = await apiUser('Drew', ['student']);
  await dropped.core.course.enrol.mutate({ courseId });
  await dropEnrolment(courseId, dropped);
  const elsewhere = await apiUser('Eli', ['student']);
  await elsewhere.core.course.enrol.mutate({ courseId: otherCourse.courseId });

  await page.getByRole('button', { name: 'Post announcement' }).click();
  await expect(page.getByText('Title is required')).toBeVisible();
  await expect(page.getByLabel('Title', { exact: true })).toBeFocused();
  await screenshot(page, 'the announcement form after an empty submit');
  await page.getByLabel('Title', { exact: true }).fill(title);
  const editor = page.getByRole('textbox', { name: 'Announcement text' });
  await editor.click();
  // Text typed then deleted leaves an empty document, which is still missing.
  await page.keyboard.type('Draft');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await page.getByRole('button', { name: 'Post announcement' }).click();
  await expect(page.getByText('Announcement text is required')).toBeVisible();
  await expect(editor).toBeFocused();
  await screenshot(
    page,
    'the announcement form with its text typed then deleted',
  );
  await page.keyboard.press('ControlOrMeta+b');
  await page.keyboard.type('Welcome to the course.');
  await screenshot(page, 'the announcement form filled in');
  await page.getByRole('button', { name: 'Post announcement' }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await screenshot(page, 'the instructor after posting');
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('');
  await screenshot(page, 'the announcement form ready for the next post');

  await studentPage.reload();
  await expect(studentPage.getByRole('heading', { name: title })).toBeVisible();
  await expect(studentPage.getByText('Welcome to the course.')).toBeVisible();
  await screenshot(studentPage, 'the announcement in the course home');
  const listed = await enrolled.core.announcement.list.query({ courseId });
  expect(listed.items.map((item) => item.title)).toEqual([title]);
  await expect(
    dropped.core.announcement.list.query({ courseId }),
  ).rejects.toThrow();
  await expect(
    elsewhere.core.announcement.list.query({ courseId }),
  ).rejects.toThrow();

  // Each enrolled student is told once; the instructor, the dropped student
  // and the other course's get nothing. Posting is the only thing that sends.
  await waitForQueuesToDrain();
  await expect
    .poll(async () => (await announcementNotifications(enrolled, title)).length)
    .toBe(1);
  expect(await announcementNotifications(dropped, title)).toHaveLength(0);
  expect(await announcementNotifications(elsewhere, title)).toHaveLength(0);

  await page.getByRole('button', { name: `Edit ${title}` }).click();
  const editing = page.getByRole('listitem').filter({
    has: page.getByRole('button', { name: 'Save changes' }),
  });
  await editing
    .getByRole('textbox', { name: 'Announcement text' })
    .fill('Welcome, and good luck.');
  await editing.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Welcome, and good luck.')).toBeVisible();

  await studentPage.reload();
  await expect(studentPage.getByText('Welcome, and good luck.')).toBeVisible();
  await expect(studentPage.getByText(/edited/)).toBeVisible();
  await screenshot(studentPage, 'the edited announcement in the course home');
  await waitForQueuesToDrain();
  expect(await announcementNotifications(enrolled, title)).toHaveLength(1);

  await page.getByRole('button', { name: `Delete ${title}` }).click();
  await page
    .getByRole('alertdialog', { name: 'Delete announcement' })
    .getByRole('button', { name: 'Delete announcement' })
    .click();
  await expect(page.getByText('No announcements yet.')).toBeVisible();
  await studentPage.reload();
  await expect(studentPage.getByRole('heading', { name: title })).toBeHidden();
  // Students keep the notification they already received.
  expect(await announcementNotifications(enrolled, title)).toHaveLength(1);
});
