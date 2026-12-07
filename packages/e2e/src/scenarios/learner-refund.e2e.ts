/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Page } from '@playwright/test';
import { apiUser, connectLocalStripe } from '../helpers/api.js';
import {
  addLesson,
  addModule,
  addTextItem,
  createCourse,
  publishCourse,
} from '../helpers/instructor-portal.js';
import { createPricedCourseViaApi } from '../helpers/payment.js';
import { PORTALS } from '../helpers/portals.js';
import { screenshot } from '../helpers/screenshots.js';
import {
  failHeldRefund,
  failNextRefund,
  holdNextRefund,
  refundSession,
  sessionIdOf,
  sessionRefunds,
} from '../helpers/stripe-stand-in.js';
import {
  expectAfterReloads,
  markItemDone,
  openCourse,
  startFirstLesson,
} from '../helpers/student-portal.js';
import { expect, test } from '../helpers/test.js';
import { newUser, signIn, testUser, uniqueName } from '../helpers/users.js';
import { expectNoSidewaysScroll, PHONE } from '../helpers/viewport.js';

const TERMS =
  "14-day refund while you've completed less than half of the course. One refund per course.";

// Buys the open course as the signed-in student and lands in it.
const buy = async (student: Page) => {
  await student.getByRole('button', { name: 'Buy now' }).click();
  await student.waitForURL(/\/stripe\/pay\//);
  await student.getByRole('button', { name: 'Pay', exact: true }).click();
  await student.waitForURL(/\/learn\/[0-9a-f-]+\/(lesson\/[0-9a-f-]+|home)$/, {
    timeout: 30_000,
  });
};

// A student who bought a course asks for their money back from its page. The
// request goes to Stripe; the enrolment ends when Stripe's signed notice
// arrives, and the page moves to the ended state on its own.
test('a student requests a refund and the enrolment ends', async ({
  browser,
}) => {
  const title = uniqueName('E2E refundable course');
  await connectLocalStripe();

  await test.step('an instructor publishes a course priced at 19.99', async () => {
    const instructor = await browser.newPage();
    await instructor.goto(`${PORTALS.instructor}/my-courses`);
    await signIn(instructor, newUser('Rae', ['instructor']));
    await createCourse(instructor, {
      title,
      summary: 'A course refunded by the end-to-end tests.',
    });
    await instructor.getByLabel('Price', { exact: true }).fill('19.99');
    await instructor.getByRole('button', { name: 'Save price' }).click();
    await expect(instructor.getByText('Saved', { exact: true })).toBeVisible();
    await addModule(instructor, 'Module one');
    await addLesson(instructor, 'Lesson one');
    await addTextItem(instructor, { title: 'Reading one', body: 'Refund.' });
    await publishCourse(instructor);
  });

  const student = await browser.newPage();

  await test.step('a visitor sees the refund terms beside the price', async () => {
    await openCourse(student, title);
    await expect(student.getByText('$19.99').first()).toBeVisible();
    await expect(student.getByText(TERMS)).toBeVisible();
    await screenshot(student, 'refund-terms-beside-the-price');
  });

  await test.step('the student buys the course', async () => {
    await student.getByRole('button', { name: 'Sign in to buy' }).click();
    await student
      .getByRole('dialog', { name: 'Sign in to buy' })
      .getByRole('link', { name: 'Continue to sign in' })
      .click();
    await signIn(student, newUser('Ari', ['student']));
    await student.getByRole('button', { name: 'Buy now' }).click();
    await student.waitForURL(/\/stripe\/pay\//);
    await student.getByRole('button', { name: 'Pay', exact: true }).click();
    await student.waitForURL(
      /\/learn\/[0-9a-f-]+\/(lesson\/[0-9a-f-]+|home)$/,
      { timeout: 30_000 },
    );
  });

  await test.step('the course page offers a refund and asks before requesting it', async () => {
    await openCourse(student, title);
    await expect(
      student.getByText(/You can request a refund until/),
    ).toBeVisible();
    await screenshot(student, 'refund-offered-on-the-course-page');
    await student.getByRole('button', { name: 'Request a refund' }).click();
    const dialog = student.getByRole('dialog', { name: 'Request a refund' });
    await expect(dialog).toContainText('$19.99');
    await expect(dialog).toContainText('refunded only once');
    await screenshot(student, 'refund-confirmation-dialog');
    await dialog.getByRole('button', { name: 'Request refund' }).click();
    await expect(student.getByText(/Refund requested on/)).toBeVisible();
    // The Request a refund button went with the dialog: focus is on the status.
    await expect(student.locator(':focus')).toContainText(
      /Refund requested on/,
    );
    await expect(
      student.getByRole('button', { name: 'Request a refund' }),
    ).toHaveCount(0);
    await screenshot(student, 'refund-requested');
  });

  await test.step('the enrolment ends once the refund is confirmed', async () => {
    await expect(student.getByText(/Your enrolment has ended\./)).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      student.getByRole('button', { name: 'Buy now' }),
    ).toBeVisible();
    await screenshot(student, 'enrolment-ended-after-refund-request');
  });
});

// A refund is refused once half the course is done, and once a student has
// been refunded for the course at their own request.
test('refund limits: half the course, once per course', async ({ browser }) => {
  const title = uniqueName('E2E refund limits course');
  await connectLocalStripe();

  await test.step('an instructor publishes a four-item course priced at 19.99', async () => {
    const instructor = await browser.newPage();
    await instructor.goto(`${PORTALS.instructor}/my-courses`);
    await signIn(instructor, newUser('Rae', ['instructor']));
    await createCourse(instructor, {
      title,
      summary: 'A course whose refunds are limited.',
    });
    await instructor.getByLabel('Price', { exact: true }).fill('19.99');
    await instructor.getByRole('button', { name: 'Save price' }).click();
    await expect(instructor.getByText('Saved', { exact: true })).toBeVisible();
    await addModule(instructor, 'Module one');
    await addLesson(instructor, 'Lesson one');
    for (const name of ['One', 'Two', 'Three', 'Four']) {
      await addTextItem(instructor, {
        title: `Reading ${name}`,
        body: name,
      });
    }
    await publishCourse(instructor);
  });

  const half = await browser.newPage();
  await test.step('a student who completes half of the course is refused', async () => {
    await openCourse(half, title);
    await expect(half.getByText(TERMS)).toBeVisible();
    await screenshot(half, 'refund-limits-terms-signed-out');
    await half.getByRole('button', { name: 'Sign in to buy' }).click();
    await half
      .getByRole('dialog', { name: 'Sign in to buy' })
      .getByRole('link', { name: 'Continue to sign in' })
      .click();
    await signIn(half, newUser('Hal', ['student']));
    await buy(half);
    await half.goto(half.url().replace(/\/(lesson\/.*|home)$/, '/home'));
    await startFirstLesson(half);
    const lesson = half.url();
    await markItemDone(half, 'Reading One');
    await markItemDone(half, 'Reading Two');
    await half.goto(lesson.replace(/\/lesson\/.*$/, ''));
    await expect(
      half.getByText("Refunds end once you've completed half of the course."),
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      half.getByRole('button', { name: 'Request a refund' }),
    ).toHaveCount(0);
    await screenshot(half, 'refund-refused-at-half-the-course');
  });

  const quarter = await browser.newPage();
  await test.step('a student at a quarter is refunded, warned, buys again and is not offered a refund', async () => {
    await openCourse(quarter, title);
    await quarter.getByRole('button', { name: 'Sign in to buy' }).click();
    await quarter
      .getByRole('dialog', { name: 'Sign in to buy' })
      .getByRole('link', { name: 'Continue to sign in' })
      .click();
    await signIn(quarter, newUser('Quin', ['student']));
    await buy(quarter);
    await quarter.goto(quarter.url().replace(/\/(lesson\/.*|home)$/, '/home'));
    await startFirstLesson(quarter);
    await markItemDone(quarter, 'Reading One');
    await openCourse(quarter, title);
    await quarter.getByRole('button', { name: 'Request a refund' }).click();
    await quarter
      .getByRole('dialog', { name: 'Request a refund' })
      .getByRole('button', { name: 'Request refund' })
      .click();
    await expect(quarter.getByText(/Your enrolment has ended\./)).toBeVisible({
      timeout: 30_000,
    });
    const warning = quarter.getByText(
      "You were refunded for this course before. If you buy it again, it can't be refunded.",
    );
    await expect(warning).toBeVisible();
    await screenshot(quarter, 'refunded-before-warning-beside-buy-now');

    await buy(quarter);
    await openCourse(quarter, title);
    await expect(
      quarter.getByText(
        "You were refunded for this course before, so this purchase can't be refunded.",
      ),
    ).toBeVisible();
    await expect(
      quarter.getByRole('button', { name: 'Request a refund' }),
    ).toHaveCount(0);
    await screenshot(quarter, 'second-purchase-offered-no-refund');
  });
});

// Stripe sends `charge.refunded` as soon as a refund is created, and can report
// later that it failed. Access ends, then comes back with the order paid, and
// the page says the refund failed.
test('a failed refund gives the access back and is shown to the student', async ({
  browser,
}) => {
  const title = uniqueName('E2E failed refund course');
  await connectLocalStripe();

  await test.step('an instructor publishes a course priced at 19.99', async () => {
    const instructor = await browser.newPage();
    await instructor.goto(`${PORTALS.instructor}/my-courses`);
    await signIn(instructor, newUser('Rae', ['instructor']));
    await createCourse(instructor, {
      title,
      summary: 'A course whose refund fails.',
    });
    await instructor.getByLabel('Price', { exact: true }).fill('19.99');
    await instructor.getByRole('button', { name: 'Save price' }).click();
    await expect(instructor.getByText('Saved', { exact: true })).toBeVisible();
    await addModule(instructor, 'Module one');
    await addLesson(instructor, 'Lesson one');
    await addTextItem(instructor, { title: 'Reading one', body: 'Refund.' });
    await publishCourse(instructor);
  });

  const student = await browser.newPage();
  let sessionId = '';
  await test.step('a student buys the course', async () => {
    await openCourse(student, title);
    await student.getByRole('button', { name: 'Sign in to buy' }).click();
    await student
      .getByRole('dialog', { name: 'Sign in to buy' })
      .getByRole('link', { name: 'Continue to sign in' })
      .click();
    await signIn(student, newUser('Fay', ['student']));
    await student.getByRole('button', { name: 'Buy now' }).click();
    await student.waitForURL(/\/stripe\/pay\//);
    sessionId = sessionIdOf(student.url());
    await student.getByRole('button', { name: 'Pay', exact: true }).click();
    await student.waitForURL(
      /\/learn\/[0-9a-f-]+\/(lesson\/[0-9a-f-]+|home)$/,
      { timeout: 30_000 },
    );
  });

  await test.step('the refund fails, and the page says so and the access is back', async () => {
    await failNextRefund(sessionId);
    await openCourse(student, title);
    await student.getByRole('button', { name: 'Request a refund' }).click();
    await student
      .getByRole('dialog', { name: 'Request a refund' })
      .getByRole('button', { name: 'Request refund' })
      .click();
    await expect(student.getByText('Your refund failed')).toBeVisible({
      timeout: 30_000,
    });
    await expect(student.getByText(/contact support/)).toBeVisible();
    await expect(student.getByText(/Refund requested on/)).toHaveCount(0);
    await expect(student.getByText(/Your enrolment has ended\./)).toHaveCount(
      0,
    );
    await expect(
      student.getByRole('button', { name: 'Request a refund' }),
    ).toHaveCount(0);
    await screenshot(student, 'refund-failed');
  });
});

// The refund is still pending when the student buys the course again, and then
// fails. The new order and enrolment stay as they are, the old order is marked
// and listed for support, and the student is told to contact support.
test('a failed refund for a course bought again is shown to the student and to an admin', async ({
  browser,
}) => {
  const title = uniqueName('E2E repurchase failed refund course');
  await connectLocalStripe();

  await test.step('an instructor publishes a course priced at 19.99', async () => {
    const instructor = await browser.newPage();
    await instructor.goto(`${PORTALS.instructor}/my-courses`);
    await signIn(instructor, newUser('Rae', ['instructor']));
    await createCourse(instructor, {
      title,
      summary: 'A course bought again after a refund that then fails.',
    });
    await instructor.getByLabel('Price', { exact: true }).fill('19.99');
    await instructor.getByRole('button', { name: 'Save price' }).click();
    await expect(instructor.getByText('Saved', { exact: true })).toBeVisible();
    await addModule(instructor, 'Module one');
    await addLesson(instructor, 'Lesson one');
    await addTextItem(instructor, { title: 'Reading one', body: 'Refund.' });
    await publishCourse(instructor);
  });

  const student = await browser.newPage();
  let firstSessionId = '';
  await test.step('a student buys the course and asks for a refund that stays pending', async () => {
    await openCourse(student, title);
    await student.getByRole('button', { name: 'Sign in to buy' }).click();
    await student
      .getByRole('dialog', { name: 'Sign in to buy' })
      .getByRole('link', { name: 'Continue to sign in' })
      .click();
    await signIn(student, newUser('Gus', ['student']));
    await student.getByRole('button', { name: 'Buy now' }).click();
    await student.waitForURL(/\/stripe\/pay\//);
    firstSessionId = sessionIdOf(student.url());
    await student.getByRole('button', { name: 'Pay', exact: true }).click();
    await student.waitForURL(
      /\/learn\/[0-9a-f-]+\/(lesson\/[0-9a-f-]+|home)$/,
      { timeout: 30_000 },
    );
    await holdNextRefund(firstSessionId);
    await openCourse(student, title);
    await student.getByRole('button', { name: 'Request a refund' }).click();
    await student
      .getByRole('dialog', { name: 'Request a refund' })
      .getByRole('button', { name: 'Request refund' })
      .click();
    await expect(student.getByText(/Your enrolment has ended\./)).toBeVisible({
      timeout: 30_000,
    });
  });

  await test.step('the student buys the course again', async () => {
    await openCourse(student, title);
    await buy(student);
  });

  await test.step('Stripe fails the first refund, and the student is told', async () => {
    await failHeldRefund(firstSessionId);
    await student.goto(`${PORTALS.student}/my-learning`);
    await student
      .getByRole('button', { name: /^Notifications/ })
      .click({ timeout: 30_000 });
    await expect(
      student.getByRole('button', {
        name: new RegExp(
          `Unread: Your refund for your earlier purchase of ${title} failed`,
        ),
      }),
    ).toBeVisible({ timeout: 30_000 });
    await screenshot(student, 'refund-failed-for-a-course-bought-again');
    // The second purchase keeps its access.
    await openCourse(student, title);
    await expect(student.getByText(/Your enrolment has ended\./)).toHaveCount(
      0,
    );
  });

  await test.step('an admin sees the order on the Payments page', async () => {
    const admin = await browser.newPage();
    await admin.goto(`${PORTALS.admin}/payments`);
    await signIn(admin, testUser('Carol'));
    await expect(
      admin.getByRole('heading', { name: 'Failed refunds' }),
    ).toBeVisible();
    await expect(admin.getByText(title)).toBeVisible();
    await screenshot(admin, 'payments-failed-refunds-listed');
    await admin.setViewportSize(PHONE);
    await expectNoSidewaysScroll(admin);
    await screenshot(admin, 'payments-failed-refunds-at-phone-width');
  });
});

// The refund is still pending when the course is made free and the student
// enrols again, and then fails. The free enrolment stays as it is, the order is
// marked and listed for support, and the table invariants still hold.
test('a failed refund for a course the student now holds for free is shown to an admin', async ({
  browser,
}) => {
  const title = uniqueName('E2E free re-enrol failed refund course');
  await connectLocalStripe();

  const instructor = await browser.newPage();
  await test.step('an instructor publishes a course priced at 19.99', async () => {
    await instructor.goto(`${PORTALS.instructor}/my-courses`);
    await signIn(instructor, newUser('Rae', ['instructor']));
    await createCourse(instructor, {
      title,
      summary: 'A course made free after a refund that then fails.',
    });
    await instructor.getByLabel('Price', { exact: true }).fill('19.99');
    await instructor.getByRole('button', { name: 'Save price' }).click();
    await expect(instructor.getByText('Saved', { exact: true })).toBeVisible();
    await addModule(instructor, 'Module one');
    await addLesson(instructor, 'Lesson one');
    await addTextItem(instructor, { title: 'Reading one', body: 'Refund.' });
    await publishCourse(instructor);
  });

  const student = await browser.newPage();
  let sessionId = '';
  await test.step('a student buys the course and asks for a refund that stays pending', async () => {
    await openCourse(student, title);
    await student.getByRole('button', { name: 'Sign in to buy' }).click();
    await student
      .getByRole('dialog', { name: 'Sign in to buy' })
      .getByRole('link', { name: 'Continue to sign in' })
      .click();
    await signIn(student, newUser('Fay', ['student']));
    await student.getByRole('button', { name: 'Buy now' }).click();
    await student.waitForURL(/\/stripe\/pay\//);
    sessionId = sessionIdOf(student.url());
    await student.getByRole('button', { name: 'Pay', exact: true }).click();
    await student.waitForURL(
      /\/learn\/[0-9a-f-]+\/(lesson\/[0-9a-f-]+|home)$/,
      { timeout: 30_000 },
    );
    await holdNextRefund(sessionId);
    await openCourse(student, title);
    await student.getByRole('button', { name: 'Request a refund' }).click();
    await student
      .getByRole('dialog', { name: 'Request a refund' })
      .getByRole('button', { name: 'Request refund' })
      .click();
    await expect(student.getByText(/Your enrolment has ended\./)).toBeVisible({
      timeout: 30_000,
    });
  });

  await test.step('the instructor makes the course free and the student enrols again', async () => {
    await instructor.reload();
    await instructor.getByLabel('Price', { exact: true }).fill('0');
    await instructor.getByRole('button', { name: 'Save price' }).click();
    await expect(instructor.getByText('Saved', { exact: true })).toBeVisible();
    await openCourse(student, title);
    await student.getByRole('button', { name: 'Enrol now' }).click();
    await student.waitForURL(
      /\/learn\/[0-9a-f-]+\/(lesson\/[0-9a-f-]+|home)$/,
      { timeout: 30_000 },
    );
  });

  await test.step('Stripe fails the refund, and the free enrolment keeps its access', async () => {
    await failHeldRefund(sessionId);
    await student.goto(`${PORTALS.student}/my-learning`);
    await student
      .getByRole('button', { name: /^Notifications/ })
      .click({ timeout: 30_000 });
    await expect(
      student.getByRole('button', {
        name: new RegExp(
          `Unread: Your refund for your earlier purchase of ${title} failed`,
        ),
      }),
    ).toBeVisible({ timeout: 30_000 });
    await openCourse(student, title);
    await expect(student.getByText(/Your enrolment has ended\./)).toHaveCount(
      0,
    );
  });

  await test.step('an admin sees the order on the Payments page', async () => {
    const admin = await browser.newPage();
    await admin.goto(`${PORTALS.admin}/payments`);
    await signIn(admin, testUser('Carol'));
    await expect(
      admin.getByRole('heading', { name: 'Failed refunds' }),
    ).toBeVisible();
    await expect(admin.getByText(title)).toBeVisible();
  });
});

// A refund Stripe still has pending is announced with `charge.refunded`, so
// access ends at once, as it does for a refund that has settled.
test('a pending refund ends the enrolment', async ({ browser }) => {
  const title = uniqueName('E2E pending refund course');
  await connectLocalStripe();

  await test.step('an instructor publishes a course priced at 19.99', async () => {
    const instructor = await browser.newPage();
    await instructor.goto(`${PORTALS.instructor}/my-courses`);
    await signIn(instructor, newUser('Rae', ['instructor']));
    await createCourse(instructor, {
      title,
      summary: 'A course whose refund stays pending.',
    });
    await instructor.getByLabel('Price', { exact: true }).fill('19.99');
    await instructor.getByRole('button', { name: 'Save price' }).click();
    await expect(instructor.getByText('Saved', { exact: true })).toBeVisible();
    await addModule(instructor, 'Module one');
    await addLesson(instructor, 'Lesson one');
    await addTextItem(instructor, { title: 'Reading one', body: 'Refund.' });
    await publishCourse(instructor);
  });

  const student = await browser.newPage();
  let sessionId = '';
  await test.step('a student buys the course', async () => {
    await openCourse(student, title);
    await student.getByRole('button', { name: 'Sign in to buy' }).click();
    await student
      .getByRole('dialog', { name: 'Sign in to buy' })
      .getByRole('link', { name: 'Continue to sign in' })
      .click();
    await signIn(student, newUser('Pia', ['student']));
    await student.getByRole('button', { name: 'Buy now' }).click();
    await student.waitForURL(/\/stripe\/pay\//);
    sessionId = sessionIdOf(student.url());
    await student.getByRole('button', { name: 'Pay', exact: true }).click();
    await student.waitForURL(
      /\/learn\/[0-9a-f-]+\/(lesson\/[0-9a-f-]+|home)$/,
      { timeout: 30_000 },
    );
  });

  await test.step('the refund stays pending, and the enrolment ends', async () => {
    await holdNextRefund(sessionId);
    await openCourse(student, title);
    await student.getByRole('button', { name: 'Request a refund' }).click();
    await student
      .getByRole('dialog', { name: 'Request a refund' })
      .getByRole('button', { name: 'Request refund' })
      .click();
    await expect(student.getByText(/Your enrolment has ended\./)).toBeVisible({
      timeout: 30_000,
    });
    await screenshot(student, 'refund-pending-enrolment-ended');
  });
});

// An operator refunds part of the order from the Stripe dashboard and Stripe
// fails it. The order must not keep that amount, or the student's own refund
// would come back short and could not be asked for again (#1283).
test("a failed partial refund does not shorten the student's own refund", async ({
  browser,
}) => {
  const title = uniqueName('E2E failed partial refund course');
  await connectLocalStripe();

  await test.step('an instructor publishes a course priced at 19.99', async () => {
    const instructor = await browser.newPage();
    await instructor.goto(`${PORTALS.instructor}/my-courses`);
    await signIn(instructor, newUser('Rae', ['instructor']));
    await createCourse(instructor, {
      title,
      summary: 'A course whose partial refund fails.',
    });
    await instructor.getByLabel('Price', { exact: true }).fill('19.99');
    await instructor.getByRole('button', { name: 'Save price' }).click();
    await expect(instructor.getByText('Saved', { exact: true })).toBeVisible();
    await addModule(instructor, 'Module one');
    await addLesson(instructor, 'Lesson one');
    await addTextItem(instructor, { title: 'Reading one', body: 'Refund.' });
    await publishCourse(instructor);
  });

  const student = await browser.newPage();
  let sessionId = '';
  await test.step('a student buys the course', async () => {
    await openCourse(student, title);
    await student.getByRole('button', { name: 'Sign in to buy' }).click();
    await student
      .getByRole('dialog', { name: 'Sign in to buy' })
      .getByRole('link', { name: 'Continue to sign in' })
      .click();
    await signIn(student, newUser('Hal', ['student']));
    await student.getByRole('button', { name: 'Buy now' }).click();
    await student.waitForURL(/\/stripe\/pay\//);
    sessionId = sessionIdOf(student.url());
    await student.getByRole('button', { name: 'Pay', exact: true }).click();
    await student.waitForURL(
      /\/learn\/[0-9a-f-]+\/(lesson\/[0-9a-f-]+|home)$/,
      { timeout: 30_000 },
    );
  });

  await test.step("an operator's partial refund of 5.00 fails", async () => {
    await failNextRefund(sessionId);
    await refundSession(sessionId, 500);
    await expect
      .poll(() => sessionRefunds(sessionId), { timeout: 30_000 })
      .toEqual([]);
  });

  await test.step('the student asks for a refund and gets the whole 19.99 back', async () => {
    await openCourse(student, title);
    await student.getByRole('button', { name: 'Request a refund' }).click();
    await student
      .getByRole('dialog', { name: 'Request a refund' })
      .getByRole('button', { name: 'Request refund' })
      .click();
    await expect(student.getByText(/Your enrolment has ended\./)).toBeVisible({
      timeout: 30_000,
    });
    expect(
      (await sessionRefunds(sessionId)).map(({ amount }) => amount),
    ).toEqual([1999]);
  });
});

// An operator refunds part of the order from the Stripe dashboard. The dialog
// promises what the student's own refund will return, not the full price
// (#1545).
test('the refund dialog promises only what is left after a partial refund', async ({
  browser,
}) => {
  const title = uniqueName('E2E partial refund dialog course');
  await connectLocalStripe();

  await test.step('an instructor publishes a course priced at 19.99', async () => {
    const instructor = await browser.newPage();
    await instructor.goto(`${PORTALS.instructor}/my-courses`);
    await signIn(instructor, newUser('Rae', ['instructor']));
    await createCourse(instructor, {
      title,
      summary: 'A course partly refunded by an operator.',
    });
    await instructor.getByLabel('Price', { exact: true }).fill('19.99');
    await instructor.getByRole('button', { name: 'Save price' }).click();
    await expect(instructor.getByText('Saved', { exact: true })).toBeVisible();
    await addModule(instructor, 'Module one');
    await addLesson(instructor, 'Lesson one');
    await addTextItem(instructor, { title: 'Reading one', body: 'Refund.' });
    await publishCourse(instructor);
  });

  const student = await browser.newPage();
  let sessionId = '';
  await test.step('a student buys the course', async () => {
    await openCourse(student, title);
    await student.getByRole('button', { name: 'Sign in to buy' }).click();
    await student
      .getByRole('dialog', { name: 'Sign in to buy' })
      .getByRole('link', { name: 'Continue to sign in' })
      .click();
    await signIn(student, newUser('Ivy', ['student']));
    await student.getByRole('button', { name: 'Buy now' }).click();
    await student.waitForURL(/\/stripe\/pay\//);
    sessionId = sessionIdOf(student.url());
    await student.getByRole('button', { name: 'Pay', exact: true }).click();
    await student.waitForURL(
      /\/learn\/[0-9a-f-]+\/(lesson\/[0-9a-f-]+|home)$/,
      { timeout: 30_000 },
    );
  });

  await test.step("an operator's partial refund of 5.00 goes through", async () => {
    await refundSession(sessionId, 500);
    await expect
      .poll(
        async () => (await sessionRefunds(sessionId)).map((r) => r.amount),
        { timeout: 30_000 },
      )
      .toEqual([500]);
  });

  await test.step('the dialog says the student will get the remaining 14.99', async () => {
    const dialog = student.getByRole('dialog', { name: 'Request a refund' });
    // The order records the refund when Stripe's notice arrives.
    await expect(async () => {
      await openCourse(student, title);
      await student.getByRole('button', { name: 'Request a refund' }).click();
      await expect(dialog).toContainText('You will be refunded $14.99.', {
        timeout: 2_000,
      });
    }).toPass({ timeout: 30_000 });
    await expect(dialog).not.toContainText('$19.99');
    await screenshot(student, 'refund-dialog-after-a-partial-refund');
    await dialog.getByRole('button', { name: 'Request refund' }).click();
    await expect(student.getByText(/Your enrolment has ended\./)).toBeVisible({
      timeout: 30_000,
    });
    expect(
      (await sessionRefunds(sessionId)).map(({ amount }) => amount),
    ).toEqual([500, 1499]);
  });
});

// The refund is the student's whatever the course costs now: when the
// instructor makes the course free, the student who paid still sees it.
test('a student who paid can still ask for a refund once the course is free', async ({
  browser,
}) => {
  const title = uniqueName('E2E refund after free course');
  await connectLocalStripe();
  const instructor = await browser.newPage();

  await test.step('an instructor publishes a course priced at 19.99', async () => {
    await instructor.goto(`${PORTALS.instructor}/my-courses`);
    await signIn(instructor, newUser('Rae', ['instructor']));
    await createCourse(instructor, {
      title,
      summary: 'A course made free after a student paid for it.',
    });
    await instructor.getByLabel('Price', { exact: true }).fill('19.99');
    await instructor.getByRole('button', { name: 'Save price' }).click();
    await expect(instructor.getByText('Saved', { exact: true })).toBeVisible();
    await addModule(instructor, 'Module one');
    await addLesson(instructor, 'Lesson one');
    await addTextItem(instructor, { title: 'Reading one', body: 'Refund.' });
    await publishCourse(instructor);
  });

  const student = await browser.newPage();
  await test.step('a student buys the course', async () => {
    await openCourse(student, title);
    await student.getByRole('button', { name: 'Sign in to buy' }).click();
    await student
      .getByRole('dialog', { name: 'Sign in to buy' })
      .getByRole('link', { name: 'Continue to sign in' })
      .click();
    await signIn(student, newUser('Gus', ['student']));
    await buy(student);
  });

  await test.step('the instructor makes the course free', async () => {
    await instructor.reload();
    await instructor.getByLabel('Price', { exact: true }).fill('0');
    await instructor.getByRole('button', { name: 'Save price' }).click();
    await expect(instructor.getByText('Saved', { exact: true })).toBeVisible();
  });

  await test.step('the course page still offers the student a refund', async () => {
    await openCourse(student, title);
    await expect(
      student.getByText(/You can request a refund until/),
    ).toBeVisible();
    await expect(
      student.getByRole('button', { name: 'Request a refund' }),
    ).toBeVisible();
    await screenshot(student, 'refund-offered-after-the-course-became-free');
  });
});

// An archived course's landing page is gone, so its course home is where a
// student who paid can still ask for their money back.
test('a student who paid can ask for a refund in an archived course', async ({
  browser,
}) => {
  const title = uniqueName('E2E refund after archive course');
  await connectLocalStripe();
  const instructor = await apiUser('Ines', ['instructor']);
  const course = await createPricedCourseViaApi(instructor, title);
  const student = await browser.newPage();

  await test.step('a student buys the course', async () => {
    await openCourse(student, title);
    await student.getByRole('button', { name: 'Sign in to buy' }).click();
    await student
      .getByRole('dialog', { name: 'Sign in to buy' })
      .getByRole('link', { name: 'Continue to sign in' })
      .click();
    await signIn(student, newUser('Ona', ['student']));
    await buy(student);
  });

  await test.step('the instructor archives the course', async () => {
    await instructor.instructor.course.archive.mutate({
      courseId: course.courseId,
    });
  });

  await test.step('the course home still offers the student a refund', async () => {
    await student.goto(`${PORTALS.student}/learn/${course.courseId}/home`);
    await expect(student.getByText('This course is archived')).toBeVisible();
    await expect(
      student.getByRole('button', { name: 'Request a refund' }),
    ).toBeVisible();
    await screenshot(student, 'refund-offered-in-an-archived-course');
  });
});

// An operator refunds the payment in the Stripe dashboard, which ends the
// enrolment, and the refund then fails. The access is back, the student is told
// it failed, and an admin sees the order on the Payments page.
test('a failed refund made in the Stripe dashboard is shown to the student and to an admin', async ({
  browser,
}) => {
  const title = uniqueName('E2E operator failed refund course');
  await connectLocalStripe();

  await test.step('an instructor publishes a course priced at 19.99', async () => {
    const instructor = await browser.newPage();
    await instructor.goto(`${PORTALS.instructor}/my-courses`);
    await signIn(instructor, newUser('Rae', ['instructor']));
    await createCourse(instructor, {
      title,
      summary: 'A course whose dashboard refund fails.',
    });
    await instructor.getByLabel('Price', { exact: true }).fill('19.99');
    await instructor.getByRole('button', { name: 'Save price' }).click();
    await expect(instructor.getByText('Saved', { exact: true })).toBeVisible();
    await addModule(instructor, 'Module one');
    await addLesson(instructor, 'Lesson one');
    await addTextItem(instructor, { title: 'Reading one', body: 'Refund.' });
    await publishCourse(instructor);
  });

  const student = await browser.newPage();
  let sessionId = '';
  await test.step('a student buys the course', async () => {
    await openCourse(student, title);
    await student.getByRole('button', { name: 'Sign in to buy' }).click();
    await student
      .getByRole('dialog', { name: 'Sign in to buy' })
      .getByRole('link', { name: 'Continue to sign in' })
      .click();
    await signIn(student, newUser('Hal', ['student']));
    await student.getByRole('button', { name: 'Buy now' }).click();
    await student.waitForURL(/\/stripe\/pay\//);
    sessionId = sessionIdOf(student.url());
    await student.getByRole('button', { name: 'Pay', exact: true }).click();
    await student.waitForURL(
      /\/learn\/[0-9a-f-]+\/(lesson\/[0-9a-f-]+|home)$/,
      { timeout: 30_000 },
    );
  });

  await test.step('an operator refunds it in Stripe, the refund fails, and the student is told', async () => {
    await failNextRefund(sessionId);
    await refundSession(sessionId);
    await student.goto(`${PORTALS.student}/my-learning`);
    // The notification is created when the refund.failed event is handled in
    // the background, so a panel loaded before that doesn't list it: reload
    // and reopen the panel until it does.
    await expectAfterReloads(student, async () => {
      await student
        .getByRole('button', { name: /^Notifications/ })
        .click({ timeout: 5_000 });
      await expect(
        student.getByRole('button', {
          name: new RegExp(`Unread: The refund for ${title} failed`),
        }),
      ).toBeVisible({ timeout: 5_000 });
    });
    await screenshot(student, 'dashboard-refund-failed');
    await openCourse(student, title);
    await expect(student.getByText(/Your enrolment has ended\./)).toHaveCount(
      0,
    );
  });

  await test.step('an admin sees the order on the Payments page', async () => {
    const admin = await browser.newPage();
    await admin.goto(`${PORTALS.admin}/payments`);
    await signIn(admin, testUser('Carol'));
    await expect(
      admin.getByRole('heading', { name: 'Failed refunds' }),
    ).toBeVisible();
    await expect(admin.getByText(title)).toBeVisible();
    await expect(
      admin.getByText('Refunded in the Stripe dashboard').first(),
    ).toBeVisible();
    await screenshot(admin, 'payments-failed-dashboard-refund-listed');
    await admin.setViewportSize(PHONE);
    await expectNoSidewaysScroll(admin);
    await screenshot(admin, 'payments-failed-dashboard-refund-at-phone-width');
  });
});
