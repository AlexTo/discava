/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { createCoreTableService } from '@discava/core-table';
import { createDraftCourseViaApi } from '../helpers/api.js';
import { apiUserFor } from '../helpers/assignment.js';
import { submitCourseForReview } from '../helpers/instructor-portal.js';
import { localSubFor } from '../helpers/notification.js';
import { PORTALS } from '../helpers/portals.js';
import { screenshot } from '../helpers/screenshots.js';
import { enrol, lessonItem, openCourse } from '../helpers/student-portal.js';
import { expect, test } from '../helpers/table-invariants.js';
import { newUser, signIn, uniqueName } from '../helpers/users.js';

// A course goes live only after an administrator approves it: the instructor
// submits it, learners can't find it while it waits, the administrator opens
// it from the queue and goes through it as a learner without leaving a trace,
// then approves it and a student finds and enrols in it.
test('an administrator reviews a submitted course as a learner, then approves it', async ({
  browser,
}) => {
  const title = uniqueName('E2E review course');
  const ivy = newUser('Ivy', ['instructor']);
  const hana = newUser('Hana', ['admin']);
  const instructorApi = await apiUserFor(ivy);
  const course = await createDraftCourseViaApi(instructorApi, title);
  const { courseId } = course;

  const instructor = await browser.newPage();
  const student = await browser.newPage();
  const admin = await browser.newPage();
  const reviewer = await browser.newPage();

  await test.step('the instructor submits the course for review', async () => {
    await instructor.goto(`${PORTALS.instructor}/my-courses/${courseId}`);
    await signIn(instructor, ivy);
    await expect(
      instructor.getByRole('heading', { level: 1, name: title }),
    ).toBeVisible();
    await expect(
      instructor.getByRole('button', { name: 'Publish' }),
    ).toHaveCount(0);
    await screenshot(instructor, 'draft course with submit for review');
    await submitCourseForReview(instructor);
    await expect(
      instructor.getByText(/Waiting for review since/),
    ).toBeVisible();
    await screenshot(instructor, 'course waiting for review');
  });

  await test.step('a student cannot find it while it waits', async () => {
    // Search matches any word, so use the title's unique suffix alone.
    const suffix = title.split(' ').at(-1) ?? title;
    await student.goto(
      `${PORTALS.student}/search?query=${encodeURIComponent(suffix)}`,
    );
    await expect(
      student.getByText(/No courses match your search/),
    ).toBeVisible();
    await expect(student.getByRole('link', { name: title })).toHaveCount(0);
    await screenshot(student, 'search without the unreviewed course');
  });

  await test.step('the administrator opens it from the queue', async () => {
    await admin.goto(`${PORTALS.admin}/courses`);
    await signIn(admin, hana);
    await expect(admin.getByRole('link', { name: title })).toBeVisible();
    await screenshot(admin, 'review queue with the submitted course');
    await admin.getByRole('link', { name: title }).click();
    await expect(
      admin.getByRole('heading', { level: 1, name: title }),
    ).toBeVisible();
    await expect(admin.getByRole('button', { name: 'Approve' })).toBeVisible();
    await screenshot(admin, 'course review screen');
  });

  await test.step('as a learner they play the video and open each item', async () => {
    const href = await admin
      .getByRole('link', { name: 'Open as a learner' })
      .getAttribute('href');
    expect(href).toContain(`/learn/${courseId}`);
    // The landing page is public, so sign in through a page that needs it.
    await reviewer.goto(
      `${PORTALS.student}/learn/${courseId}/lesson/${course.lessonId}`,
    );
    await signIn(reviewer, hana);
    await reviewer.goto(new URL(href ?? '', PORTALS.student).toString());
    await expect(
      reviewer.getByText(
        "You're reviewing this course as an administrator. Nothing you do here is saved.",
      ),
    ).toBeVisible();
    await screenshot(reviewer, 'reviewer landing page');
    await reviewer.getByRole('link', { name: 'Start reviewing' }).click();
    await reviewer.waitForURL(/\/learn\/[0-9a-f-]+\/home$/);
    await expect(reviewer.getByText(/You're enrolled in/)).toHaveCount(0);
    await screenshot(reviewer, 'reviewer course home without enrolled notice');

    await reviewer.goto(
      `${PORTALS.student}/learn/${courseId}/lesson/${course.lessonId}`,
    );
    for (const title of ['Reading 1', 'Reading 2', 'Check']) {
      await expect(lessonItem(reviewer, title)).toBeVisible();
    }
    await expect(
      reviewer.getByRole('button', { name: 'Mark as done' }),
    ).toHaveCount(0);
    await screenshot(reviewer, 'reviewer lesson, read only');
  });

  await test.step('nothing the administrator did was saved', async () => {
    const userId = localSubFor(hana.username);
    const coreTable = await createCoreTableService();
    const { entities } = coreTable;
    for (const records of [
      (await entities.itemCompletion.query.primary({ userId }).go()).data,
      (await entities.videoPosition.query.primary({ userId }).go()).data,
      (await entities.quizAttempt.query.primary({ userId }).go()).data,
    ]) {
      expect(records).toHaveLength(0);
    }
  });

  await test.step('the administrator approves it', async () => {
    await admin.getByRole('button', { name: 'Approve' }).click();
    await screenshot(admin, 'approve confirmation');
    await admin
      .getByRole('alertdialog', { name: /Approve/ })
      .or(admin.getByRole('dialog', { name: /Approve/ }))
      .getByRole('button', { name: 'Approve' })
      .click();
    await expect(
      admin.getByText('Published', { exact: true }).first(),
    ).toBeVisible();
    await screenshot(admin, 'course approved and published');
  });

  await test.step('the student finds and enrols in it', async () => {
    await openCourse(student, title);
    await screenshot(student, 'approved course in search');
    await enrol(student, newUser('Sam', ['student']));
    await expect(
      student.getByRole('heading', { level: 1, name: title }),
    ).toBeVisible();
    await screenshot(student, 'student enrolled in the approved course');
  });
});

// Review is a conversation: the administrator sends the course back with
// feedback, the instructor reads it in the editor, submits again, and the
// administrator sees both submissions and the feedback in the history. An
// instructor can also take a waiting course back.
test('an administrator requests changes, the instructor resubmits, and another course is withdrawn', async ({
  browser,
}) => {
  const title = uniqueName('E2E changes course');
  const withdrawnTitle = uniqueName('E2E withdrawn course');
  const feedback = 'Add a lesson on testing.\nThe price looks too high.';
  const ivy = newUser('Ivy', ['instructor']);
  const hana = newUser('Hana', ['admin']);
  const instructorApi = await apiUserFor(ivy);
  const { courseId } = await createDraftCourseViaApi(instructorApi, title);
  const other = await createDraftCourseViaApi(instructorApi, withdrawnTitle);
  await instructorApi.instructor.course.submitForReview.mutate({
    courseId: other.courseId,
  });

  const instructor = await browser.newPage();
  const admin = await browser.newPage();

  await test.step('the instructor submits the course', async () => {
    await instructor.goto(`${PORTALS.instructor}/my-courses/${courseId}`);
    await signIn(instructor, ivy);
    await submitCourseForReview(instructor);
  });

  await test.step('the administrator requests changes', async () => {
    await admin.goto(`${PORTALS.admin}/courses/${courseId}`);
    await signIn(admin, hana);
    await admin.getByRole('button', { name: 'Request changes' }).click();
    const dialog = admin.getByRole('dialog', { name: 'Request changes' });
    await dialog.getByRole('button', { name: 'Send feedback' }).click();
    await expect(dialog.getByLabel('Feedback')).toBeFocused();
    await screenshot(admin, 'request changes without feedback');
    await dialog.getByLabel('Feedback').fill(feedback);
    await screenshot(admin, 'request changes dialog with feedback');
    await dialog.getByRole('button', { name: 'Send feedback' }).click();
    await expect(admin.getByText('Changes requested.')).toBeAttached();
    await expect(
      admin.getByText('Draft', { exact: true }).first(),
    ).toBeVisible();
    await screenshot(admin, 'course sent back to draft');
  });

  await test.step('the instructor sees the feedback and a notification', async () => {
    await instructor.reload();
    const banner = instructor.getByTestId('course-review-banner');
    await expect(banner).toContainText('Changes requested by');
    await expect(banner).toContainText('Add a lesson on testing.');
    await expect(banner).toContainText('The price looks too high.');
    await screenshot(instructor, 'editor with the requested changes');

    // At phone width the title wraps instead of clipping, so the date shows.
    const viewport = instructor.viewportSize();
    await instructor.setViewportSize({ width: 375, height: 800 });
    await expect(banner).toContainText(
      /Changes requested by .+ on \w+ \d+, \d{4}/,
    );
    await screenshot(instructor, 'requested changes banner at phone width');
    if (viewport) await instructor.setViewportSize(viewport);

    const { items } = await instructorApi.core.notification.list.query({});
    expect(
      items.filter((item) => item.type === 'course_review.changes_requested'),
    ).toHaveLength(1);
  });

  await test.step('the instructor submits it again, and the banner goes', async () => {
    await submitCourseForReview(instructor);
    await expect(instructor.getByTestId('course-review-banner')).toHaveCount(0);
    await expect(
      instructor.getByRole('heading', { name: 'Review history' }),
    ).toBeVisible();
    await screenshot(instructor, 'resubmitted course with its review history');
  });

  await test.step('the administrator sees both submissions and the feedback', async () => {
    await admin.reload();
    const history = admin.getByRole('list', { name: 'History' });
    await expect(history.getByText(/Submitted for review/)).toHaveCount(2);
    await expect(history.getByText(/Changes requested/)).toHaveCount(1);
    await expect(history).toContainText('The price looks too high.');
    await screenshot(admin, 'history with both submissions and the feedback');
  });

  await test.step('the instructor withdraws a second course from review', async () => {
    await instructor.goto(`${PORTALS.instructor}/my-courses/${other.courseId}`);
    await expect(
      instructor.getByText(/Waiting for review since/),
    ).toBeVisible();
    await instructor
      .getByRole('button', { name: 'Withdraw from review' })
      .click();
    await screenshot(instructor, 'withdraw from review confirmation');
    await instructor
      .getByRole('alertdialog', { name: 'Withdraw from review' })
      .getByRole('button', { name: 'Withdraw from review' })
      .click();
    await expect(
      instructor.getByRole('button', { name: 'Submit for review' }),
    ).toBeVisible();
    await expect(instructor.locator('#course-actions')).toBeFocused();
    await screenshot(instructor, 'course withdrawn from review');

    const history = await instructorApi.instructor.course.reviewHistory.query({
      courseId: other.courseId,
    });
    expect(history.history.map(({ type }) => type)).toEqual([
      'withdrawn',
      'submitted',
    ]);
  });
});
