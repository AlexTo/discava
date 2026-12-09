/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { createCoreTableService } from '@discava/core-table';
import {
  accessTokenFor,
  anonymousCoreClient,
  apiUser,
  createDraftCourseViaApi,
  createPublishedCourseViaApi,
  textBody,
} from '../helpers/api.js';
import { apiUserFor } from '../helpers/assignment.js';
import {
  hideItem,
  submitCourseForReview,
} from '../helpers/instructor-portal.js';
import { localSubFor } from '../helpers/notification.js';
import { startCheckout } from '../helpers/payment.js';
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
  // The administrator home at the desktop width the UI rules name (1440px).
  const home = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });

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

  await test.step('the administrator home counts it as waiting', async () => {
    await admin.goto(`${PORTALS.admin}/`);
    await signIn(admin, hana);
    await expect(
      admin.getByText(/courses? waiting for review\./),
    ).toBeVisible();
    await screenshot(admin, 'admin home with a course waiting for review');
  });

  await test.step('the administrator opens it from the queue', async () => {
    await admin.goto(`${PORTALS.admin}/courses`);
    await expect(admin.getByRole('link', { name: title })).toBeVisible();
    await screenshot(admin, 'review queue with the submitted course');
    await admin
      .getByLabel('Find by title')
      .fill(title.toLowerCase().slice(-12));
    await admin.getByRole('button', { name: 'Search' }).click();
    await expect(admin.getByRole('link', { name: title })).toBeVisible();
    await expect(admin).toHaveURL(/title=/);
    await screenshot(admin, 'review queue found by part of the title');
    await admin.getByRole('button', { name: 'Clear' }).click();
    await expect(admin).not.toHaveURL(/title=/);
    await expect(admin.getByRole('link', { name: title })).toBeVisible();
    await admin.goto(`${PORTALS.admin}/courses?title=2024`);
    await expect(admin.getByLabel('Find by title')).toHaveValue('2024');
    await expect(admin).toHaveURL(/[?&]title=2024(&|$)/);
    await screenshot(
      admin,
      'review queue opened from a link searching for 2024',
    );
    await admin.goto(`${PORTALS.admin}/courses`);
    await expect(admin.getByRole('link', { name: title })).toBeVisible();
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
    // The link goes through the student portal's sign-in route: the
    // administrator's session lives on the admin portal only.
    expect(href).toContain(
      `/signin?redirect=${encodeURIComponent(`/learn/${courseId}`)}`,
    );
    // The reviewer page is a fresh browser context, signed out of the student
    // portal, as the administrator's new tab is. Following the link sends it
    // through sign-in and back to the course, not to "Course not found".
    await reviewer.goto(new URL(href ?? '', PORTALS.student).toString());
    await signIn(reviewer, hana);
    await expect(reviewer).toHaveURL(new RegExp(`/learn/${courseId}$`));
    await expect(
      reviewer.getByText(
        "You're reviewing this course as an administrator. Nothing you do here is saved.",
      ),
    ).toBeVisible();
    await expect(reviewer.getByText('Course not found')).toHaveCount(0);
    await screenshot(
      reviewer,
      'reviewer landing page opened from the learner link',
    );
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

  // Other scenarios share the queue, so the card is read right before and right
  // after the approval, on a page of its own, rather than compared with a figure.
  const waitingOnHome = async () => {
    const text = await home
      .getByText(/courses? waiting for review\.|No courses are waiting/)
      .innerText();
    return Number(text.match(/^(\d+) /)?.[1] ?? 0);
  };
  let waitingBefore = 0;

  await test.step('the administrator approves it', async () => {
    await home.goto(`${PORTALS.admin}/`);
    await signIn(home, hana);
    await expect(home.getByText(/courses? waiting for review\./)).toBeVisible();
    waitingBefore = await waitingOnHome();
    await screenshot(home, 'admin home at 1440px before the approval');
    expect(waitingBefore).toBeGreaterThanOrEqual(1);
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

  await test.step('the administrator home counts one fewer', async () => {
    // Another scenario may submit a course meanwhile, so wait for the fall
    // rather than for an exact figure; a card that kept its count never falls.
    await expect
      .poll(
        async () => {
          await home.reload();
          await expect(
            home.getByText(
              /courses? waiting for review\.|No courses are waiting/,
            ),
          ).toBeVisible();
          return waitingOnHome();
        },
        { timeout: 30_000 },
      )
      .toBeLessThan(waitingBefore);
    await screenshot(home, 'admin home after the approval');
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
  const { courseId, moduleId, lessonId } = await createDraftCourseViaApi(
    instructorApi,
    title,
  );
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

  await test.step('the administrator sees a content edit made after submission', async () => {
    await instructorApi.instructor.contentItem.createText.mutate({
      courseId,
      moduleId,
      lessonId,
      title: 'Added after submission',
      body: textBody('Added after submission'),
    });
    await admin.goto(`${PORTALS.admin}/courses`);
    await signIn(admin, hana);
    const row = admin.getByRole('row').filter({ hasText: title });
    await expect(row.getByText('Changed after submission')).toBeVisible();
    await screenshot(
      admin,
      'review queue marking a course changed after submission',
    );
    await admin.goto(`${PORTALS.admin}/courses/${courseId}`);
    await expect(admin.getByText('Changed after submission')).toBeVisible();
    await screenshot(admin, 'review screen marking a change after submission');
  });

  await test.step('approving is refused when the course changed after the administrator opened it', async () => {
    await instructorApi.instructor.contentItem.createText.mutate({
      courseId,
      moduleId,
      lessonId,
      title: 'Added while reviewing',
      body: textBody('Added while reviewing'),
    });
    await admin.getByRole('button', { name: 'Approve' }).click();
    const dialog = admin.getByRole('dialog', { name: 'Approve this course' });
    await dialog.getByRole('button', { name: 'Approve course' }).click();
    await expect(dialog).toContainText('Added while reviewing');
    await expect(dialog).toContainText('Look through it again');
    await screenshot(
      admin,
      'approval refused for a change the reviewer has not seen',
    );
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
  });

  await test.step('the administrator requests changes', async () => {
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

    // The date is the portal's day-month-year format, whatever the browser's locale.
    await expect(banner).toContainText(
      /Changes requested by .+ on \d{1,2} [A-Z][a-z]{2} \d{4}/,
    );
    await screenshot(instructor, 'requested changes banner with its date');

    // At phone width the title wraps instead of clipping, so the date shows.
    const viewport = instructor.viewportSize();
    await instructor.setViewportSize({ width: 375, height: 800 });
    await expect(banner).toContainText(
      /Changes requested by .+ on \d{1,2} [A-Z][a-z]{2} \d{4}/,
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

// An administrator takes a published course down: it leaves search and the
// public pages, checkout is refused, the enrolled learner reads it read-only,
// and the instructor sees the reason, edits a lesson and resubmits. Approval
// brings it back. A direct restore also brings it back, and a course the
// instructor had archived stays archived when it is restored.
test('an administrator takes a course down and restores it', async ({
  browser,
}) => {
  const title = uniqueName('E2E takedown course');
  const reason = 'Copied from another course.\nPlease write your own.';
  const ivy = newUser('Ivy', ['instructor']);
  const hana = newUser('Hana', ['admin']);
  const sam = newUser('Sam', ['student']);
  const instructorApi = await apiUserFor(ivy);
  const { courseId } = await createPublishedCourseViaApi(instructorApi, title);
  const suffix = title.split(' ').at(-1) ?? title;
  const searchGone = async (page: typeof student) =>
    expect(async () => {
      await page.goto(
        `${PORTALS.student}/search?query=${encodeURIComponent(suffix)}`,
      );
      await expect(page.getByText(/No courses match your search/)).toBeVisible({
        timeout: 2_000,
      });
    }).toPass({ timeout: 60_000 });

  const student = await browser.newPage();
  const instructor = await browser.newPage();
  const admin = await browser.newPage();

  await test.step('a learner enrols', async () => {
    await openCourse(student, title);
    await enrol(student, sam);
    await screenshot(student, 'learner enrolled before the takedown');
  });

  await test.step('the administrator takes the course down', async () => {
    await admin.goto(`${PORTALS.admin}/courses/${courseId}`);
    await signIn(admin, hana);
    await admin.getByRole('button', { name: 'Take down' }).click();
    const dialog = admin.getByRole('dialog', { name: 'Take down this course' });
    await dialog.getByRole('button', { name: 'Take down course' }).click();
    await expect(dialog.getByLabel('Reason')).toBeFocused();
    await screenshot(admin, 'take down without a reason');
    await dialog.getByLabel('Reason').fill(reason);
    await screenshot(admin, 'take down dialog with a reason');
    await dialog.getByRole('button', { name: 'Take down course' }).click();
    await expect(admin.getByText('Course taken down.')).toBeAttached();
    await expect(
      admin.getByText('Taken down', { exact: true }).first(),
    ).toBeVisible();
    await screenshot(admin, 'course taken down');
  });

  await test.step('it is gone from search and the public page, and checkout is refused', async () => {
    const visitor = await browser.newPage();
    await searchGone(visitor);
    await screenshot(visitor, 'search without the taken-down course');
    await expect(
      anonymousCoreClient().course.publicView.query({ courseId }),
    ).rejects.toMatchObject({ data: { code: 'NOT_FOUND' } });
    // Checkout reads the request's origin, which startCheckout sends.
    await expect(
      startCheckout(await accessTokenFor(['student'], 'Nia'), courseId),
    ).rejects.toMatchObject({ data: { code: 'NOT_FOUND' } });
    const newcomer = await apiUser('Nia', ['student']);
    await expect(
      newcomer.core.course.enrol.mutate({ courseId }),
    ).rejects.toMatchObject({ data: { code: 'NOT_FOUND' } });
  });

  await test.step('the enrolled learner reads it read-only', async () => {
    await student.goto(`${PORTALS.student}/learn/${courseId}/home`);
    await expect(student.getByText('This course is archived')).toBeVisible();
    await screenshot(student, 'enrolled learner reads the taken-down course');
    // The public page is gone, so the player offers no link to it.
    await expect(
      student.getByRole('link', { name: 'Course page' }),
    ).toHaveCount(0);
    await screenshot(
      student,
      'taken-down course home without a course page link',
    );
  });

  await test.step('the instructor sees the reason, edits a lesson and resubmits', async () => {
    await instructor.goto(`${PORTALS.instructor}/my-courses/${courseId}`);
    await signIn(instructor, ivy);
    const banner = instructor.getByTestId('course-review-banner');
    await expect(banner).toContainText('This course was taken down by');
    await expect(banner).toContainText('Copied from another course.');
    await expect(
      instructor.getByText(/An administrator took this course down/),
    ).toBeVisible();
    await expect(
      instructor.getByRole('button', { name: /Archive|Restore/ }),
    ).toHaveCount(0);
    await screenshot(instructor, 'taken-down course with the reason');
    await hideItem(instructor, 'text', 'Reading 2');
    await screenshot(instructor, 'lesson edited in the taken-down course');
    await submitCourseForReview(instructor);
    await expect(
      instructor.getByText(/Waiting for review since/),
    ).toBeVisible();
    await screenshot(instructor, 'taken-down course resubmitted');
  });

  await test.step('the administrator approves it, and it is back in search', async () => {
    await admin.reload();
    await admin.getByRole('button', { name: 'Approve' }).click();
    await admin
      .getByRole('dialog', { name: /Approve/ })
      .getByRole('button', { name: 'Approve course' })
      .click();
    await expect(
      admin.getByText('Published', { exact: true }).first(),
    ).toBeVisible();
    await openCourse(student, title);
    await screenshot(student, 'approved course back in search');
  });

  await test.step('taken down again and restored directly, it is back in search', async () => {
    await admin.getByRole('button', { name: 'Take down' }).click();
    const dialog = admin.getByRole('dialog', { name: 'Take down this course' });
    await dialog.getByLabel('Reason').fill('Second look.');
    await dialog.getByRole('button', { name: 'Take down course' }).click();
    await expect(admin.getByText('Course taken down.')).toBeAttached();

    await admin.getByRole('button', { name: 'Restore' }).click();
    await screenshot(admin, 'restore confirmation');
    await admin
      .getByRole('dialog', { name: 'Restore this course' })
      .getByRole('button', { name: 'Restore course' })
      .click();
    await expect(admin.getByText('Course restored.')).toBeAttached();
    await expect(
      admin.getByText('Published', { exact: true }).first(),
    ).toBeVisible();
    await screenshot(admin, 'course restored to published');
    await openCourse(student, title);
  });

  await test.step('a course the instructor archived stays archived when restored', async () => {
    await instructorApi.instructor.course.archive.mutate({ courseId });
    await admin.reload();
    await admin.getByRole('button', { name: 'Take down' }).click();
    const dialog = admin.getByRole('dialog', { name: 'Take down this course' });
    await dialog.getByLabel('Reason').fill('Archived and still wrong.');
    await dialog.getByRole('button', { name: 'Take down course' }).click();
    await expect(admin.getByText('Course taken down.')).toBeAttached();
    await admin.getByRole('button', { name: 'Restore' }).click();
    await admin
      .getByRole('dialog', { name: 'Restore this course' })
      .getByRole('button', { name: 'Restore course' })
      .click();
    await expect(admin.getByText('Course restored.')).toBeAttached();
    await expect(
      admin.getByText('Archived', { exact: true }).first(),
    ).toBeVisible();
    await screenshot(admin, 'restored course stays archived');
    await searchGone(student);
  });

  await test.step('an archived course that was never published offers no take down', async () => {
    const draft = await createDraftCourseViaApi(
      instructorApi,
      uniqueName('E2E never published'),
    );
    await instructorApi.instructor.course.archive.mutate({
      courseId: draft.courseId,
    });
    await admin.goto(`${PORTALS.admin}/courses/${draft.courseId}`);
    await expect(
      admin.getByText('Archived', { exact: true }).first(),
    ).toBeVisible();
    await expect(admin.getByRole('button', { name: 'Take down' })).toHaveCount(
      0,
    );
    await expect(
      admin.getByText(
        "This course was never published, so there's nothing to take down.",
      ),
    ).toBeVisible();
    await screenshot(admin, 'archived course never published has no take down');
  });
});
