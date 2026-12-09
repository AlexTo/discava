/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { readFile } from 'node:fs/promises';
import {
  type ApiUser,
  apiUser,
  connectLocalPayments,
  connectLocalStripe,
  createCaptionedVideoViaApi,
  createDraftCourseViaApi,
  createPublishedCourseViaApi,
  publishThroughReview,
  textBody,
} from '../helpers/api.js';
import {
  apiUserFor,
  createUploadAssignmentCourse,
  openSubmissionReview,
  openSubmissions,
  uploadSubmissionFile,
} from '../helpers/assignment.js';
import { openCaptionsDialog } from '../helpers/captions.js';
import { createRevokableCertificateViaApi } from '../helpers/certificate.js';
import { uniqueCode } from '../helpers/coupon.js';
import { newPostId } from '../helpers/discussion.js';
import { WORKSHEET_PDF } from '../helpers/files.js';
import { createCourse } from '../helpers/instructor-portal.js';
import { PORTALS } from '../helpers/portals.js';
import { screenshot } from '../helpers/screenshots.js';
import { expectAfterReloads, openCourse } from '../helpers/student-portal.js';
import { expect, test } from '../helpers/test.js';
import {
  longGivenName,
  longName,
  newUser,
  signIn,
  uniqueName,
} from '../helpers/users.js';
import {
  openVideoQuestions,
  setVideoQuestionsViaApi,
} from '../helpers/video-questions.js';
import {
  expectDialogFits,
  expectNoSidewaysScroll,
  expectOnScreen,
  expectTargetAtLeast24,
  PHONE,
} from '../helpers/viewport.js';
import { waitForAnalytics } from '../helpers/wait-for-analytics.js';

// The instructor portal on a small phone: pages fit the width, however long
// the names and text, and every action is on screen.
test.use({ viewport: PHONE });

test('the grading queue on the instructor home page fits a phone with long names', async ({
  page,
}) => {
  const ivy = newUser(longGivenName('Ivy'), ['instructor']);
  const instructor = await apiUserFor(ivy);
  const tess = await apiUser('Tess', ['student']);
  const long = await createUploadAssignmentCourse(instructor, {
    courseTitle: `${uniqueName('E2E phone queue course')} ${'x'.repeat(60)}`,
    assignmentTitle: `Assignment ${'y'.repeat(60)}`,
  });
  await tess.core.course.enrol.mutate({ courseId: long.courseId });
  await tess.core.assignment.submit.mutate(
    await uploadSubmissionFile(tess, long, 'a.txt', Buffer.from('a')),
  );

  await page.goto(`${PORTALS.instructor}/`);
  await signIn(page, ivy);
  const queue = page.getByRole('region', { name: 'Waiting for grading' });
  await expect(queue.getByRole('link')).toHaveCount(1);
  await expectNoSidewaysScroll(page);
  await screenshot(page, 'grading queue at phone width');
});

// A 70-character word in an assignment title wraps in the review page's
// subtitle instead of widening the page (#960).
test('the submission review subtitle wraps a long assignment title', async ({
  page,
}) => {
  const ivy = newUser(longGivenName('Ivy'), ['instructor']);
  const instructor = await apiUserFor(ivy);
  const tess = await apiUser('Tess', ['student']);
  const assignmentTitle = 'y'.repeat(70);
  const ref = await createUploadAssignmentCourse(instructor, {
    courseTitle: uniqueName('E2E phone subtitle course'),
    assignmentTitle,
  });
  await tess.core.course.enrol.mutate({ courseId: ref.courseId });
  await tess.core.assignment.submit.mutate(
    await uploadSubmissionFile(tess, ref, 'a.txt', Buffer.from('a')),
  );

  await page.goto(`${PORTALS.instructor}/my-courses`);
  await signIn(page, ivy);
  await openSubmissions(page, ref, assignmentTitle);
  await openSubmissionReview(page, 'Tess');
  await expect(page.getByText(assignmentTitle).first()).toBeVisible();
  await expectNoSidewaysScroll(page);
  await screenshot(page, 'submission review with a long assignment title');
});

// The instructor portal's course editor on a small phone: every control in
// the module, lesson and item rows is on screen, however long the titles, and
// the lesson-item dialogs fit with their Save in reach.
test('the course editor fits a phone', async ({ page }) => {
  const iris = newUser(longGivenName('Iris'), ['instructor', 'student']);
  const instructor = await apiUserFor(iris);
  const api = instructor.instructor;
  const longWord = 'x'.repeat(70);
  const longTitle = (n: number) =>
    `${n}: a title that runs on and on, well past sixty characters in all`.padEnd(
      80,
      '.',
    );

  // The first lesson holds a video, made with its own course.
  const video = await createCaptionedVideoViaApi(
    instructor,
    uniqueName('E2E phone editor'),
  );
  const { courseId, moduleId, lessonId } = video;
  const textTitle = `Reading with ${longWord}`;
  const quizTitle = longTitle(0);
  const lesson = { courseId, moduleId, lessonId };

  await api.contentItem.createText.mutate({
    ...lesson,
    title: textTitle,
    body: textBody(`A body with ${longWord} in it`),
  });
  const pdf = await readFile(WORKSHEET_PDF);
  const fileTarget = await api.contentItem.createFileUploadUrl.mutate({
    ...lesson,
    fileName: 'worksheet.pdf',
    fileSize: pdf.byteLength,
  });
  await fetch(fileTarget.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/pdf' },
    body: new Uint8Array(pdf),
  });
  await api.contentItem.createFile.mutate({
    ...lesson,
    contentItemId: fileTarget.contentItemId,
    title: longTitle(1),
    objectKey: fileTarget.objectKey,
    fileName: 'worksheet.pdf',
  });
  const questionIds = Array.from({ length: 12 }, (_, i) => `q${i + 1}`);
  await api.contentItem.createQuiz.mutate({
    ...lesson,
    title: quizTitle,
    questions: questionIds.map((questionId, i) => ({
      questionId,
      kind: 'single' as const,
      prompt: textBody(
        i === 0
          ? 'A long question. '.repeat(30).slice(0, 500)
          : `Question ${i + 1}?`,
      ),
      options: [
        { optionId: 'a', text: 'Right' },
        { optionId: 'b', text: 'Wrong' },
      ],
    })),
    answerKey: Object.fromEntries(
      questionIds.map((id) => [id, { correctOptionIds: ['a'] }]),
    ),
    settings: {
      passMarkPercent: 50,
      attemptsAllowed: 2,
      shuffleOptions: false,
      revealAnswers: 'never',
    },
  });
  await setVideoQuestionsViaApi(instructor, video, [
    {
      questionId: 'v1',
      prompt: 'A long video question. '.repeat(20).slice(0, 400),
      options: ['Colour bars', 'A cat'],
      correct: 0,
      atSeconds: 1,
    },
  ]);

  // Three modules of three lessons with long titles; the first lesson above
  // counts as one of the first module's.
  for (let m = 0; m < 3; m++) {
    const module =
      m === 0
        ? { moduleId }
        : await api.module.create.mutate({
            courseId,
            title: m === 1 ? longWord : longTitle(10 + m),
          });
    for (let l = m === 0 ? 1 : 0; l < 3; l++) {
      await api.lesson.create.mutate({
        courseId,
        moduleId: module.moduleId,
        title: l === 0 && m === 1 ? longWord : longTitle(20 + m * 3 + l),
      });
    }
  }
  await publishThroughReview(instructor, courseId);
  const archived = [
    await api.lesson.create.mutate({
      courseId,
      moduleId,
      title: longTitle(90),
    }),
    await api.lesson.create.mutate({ courseId, moduleId, title: longWord }),
  ];
  for (const { lessonId: archivedId } of archived) {
    await api.lesson.delete.mutate({
      courseId,
      moduleId,
      lessonId: archivedId,
    });
  }

  await page.goto(`${PORTALS.instructor}/my-courses`);
  await signIn(page, iris);
  await page.goto(`${PORTALS.instructor}/my-courses/${courseId}`);
  const content = page.getByRole('region', { name: 'Course content' });
  await expect(content).toBeVisible();

  await test.step('every control is on screen, and each item says what it is', async () => {
    await expectNoSidewaysScroll(page);
    await expectOnScreen(content.getByRole('button'));
    for (const title of [textTitle, quizTitle, longTitle(1)]) {
      await expect(content.getByText(title, { exact: true })).toBeVisible();
    }
    // Every long title, a module's included, wraps inside the screen: the
    // card clips overflow, so a sideways-scroll check alone would miss it.
    for (const title of [longWord, longTitle(12)]) {
      const titles = await content.getByText(title, { exact: true }).all();
      expect(titles.length).toBeGreaterThan(0);
      for (const element of titles) {
        await expect(element).toBeVisible();
        const box = await element.boundingBox();
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
          PHONE.width,
        );
      }
    }
    // An item's title takes the row's width, its controls wrap below it.
    const itemTitle = content.getByText(textTitle, { exact: true });
    const titleBox = await itemTitle.boundingBox();
    const rowBox = await itemTitle.locator('xpath=..').boundingBox();
    expect(titleBox?.width ?? 0).toBeGreaterThanOrEqual(
      (rowBox?.width ?? Infinity) * 0.8,
    );
    await itemTitle.scrollIntoViewIfNeeded();
    await screenshot(
      page,
      'content item title takes the full row at phone width',
    );
    await content.scrollIntoViewIfNeeded();
    await screenshot(page, 'course editor at phone width', { fullPage: true });
  });

  await test.step('the landing page checklist\'s "Add it" links are big enough to hit', async () => {
    const addIt = page.getByRole('link', { name: /^Add it: / });
    for (const link of await addIt.all()) {
      await expectTargetAtLeast24(link);
    }
    await screenshot(page, 'landing page checklist Add it links');
  });

  await test.step('the editor does not scroll sideways at 200% text zoom on a desktop', async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    // Scaling the root font size makes rem lengths follow, as text-only zoom
    // does, but media queries still measure rem against the browser's default
    // size, so `md:` rules keep matching here. Real zoom needs the browser's
    // own font-size setting; this step guards the rem-sized layout only.
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expectNoSidewaysScroll(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await screenshot(page, 'course editor at 200% text zoom');
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '';
    });
    await page.setViewportSize(PHONE);
  });

  await test.step('the content comes first, and the section links lead to each section', async () => {
    await page.evaluate(() => window.scrollTo(0, 0));
    const headerBox = await page.locator('main section').first().boundingBox();
    const headingBox = await page
      .getByRole('heading', { name: 'Course content', level: 2 })
      .boundingBox();
    expect(headingBox?.y ?? Infinity).toBeLessThanOrEqual(
      (headerBox?.y ?? 0) + (headerBox?.height ?? 0) + 812,
    );
    const links = page.getByRole('navigation', { name: 'Course sections' });
    await expect(links).toBeVisible();
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'course editor section links');

    await links.getByRole('link', { name: 'Announcements' }).click();
    await expect(page).toHaveURL(
      new RegExp(`/my-courses/${courseId}#announcements$`),
    );
    const heading = page.getByRole('heading', { name: 'Announcements' });
    await expect(heading).toBeInViewport();
    await expect(heading).toBeFocused();
    await screenshot(page, 'announcements heading clear of the header');
  });

  await test.step('the archived rows fit, with Restore and Delete on screen', async () => {
    const archivedSection = page.getByRole('region', { name: 'Archived' });
    await archivedSection.scrollIntoViewIfNeeded();
    await expect(archivedSection).toBeVisible();
    await expectOnScreen(archivedSection.getByRole('button'));
    await screenshot(page, 'archived rows at phone width');
  });

  await test.step("a section's address opens the editor at that section", async () => {
    // A reload loads the page afresh, as a new tab would, but keeps this
    // tab's session, which a new tab would not have.
    await page.goto(`${page.url().split('#')[0]}#archived`);
    await page.reload();
    const heading = page.getByRole('heading', { name: 'Archived', level: 2 });
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport();
    await screenshot(page, 'archived address opened on a fresh load');
  });

  await test.step('the quiz builder fits, with Save in reach', async () => {
    await content.getByRole('button', { name: `Edit ${quizTitle}` }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    for (const radio of await dialog
      .getByRole('radio', { name: /^Option \d is correct$/ })
      .all()) {
      await expectTargetAtLeast24(radio);
    }
    await expectTargetAtLeast24(
      dialog.getByRole('checkbox', { name: 'Unlimited' }),
    );
    await expectTargetAtLeast24(
      dialog.getByRole('checkbox', {
        name: 'Shuffle the options for each student',
      }),
    );
    await screenshot(page, 'quiz builder radios and checkboxes');
    await dialog.getByRole('button', { name: 'Collapse Question 1' }).click();
    const summary = dialog
      .locator('#quiz-section-q2')
      .getByText('Question 2?', { exact: true });
    await expect(summary).toBeVisible();
    expect((await summary.boundingBox())?.width).toBeGreaterThanOrEqual(100);
    await screenshot(
      page,
      'quiz builder collapsed question text at phone width',
    );
    await expectDialogFits(dialog);
    await expectOnScreen(dialog.getByRole('button', { name: 'Save quiz' }));
    await screenshot(page, 'quiz builder at phone width');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  await test.step('a new quiz fits with a long word in its description', async () => {
    await page
      .getByRole('button', { name: 'Quiz', exact: true })
      .last()
      .click();
    const dialog = page.getByRole('dialog', { name: 'New quiz' });
    await dialog
      .getByLabel('Description (optional)')
      .fill(`Read this first: ${longWord}`);
    await expectDialogFits(dialog);
    await expectOnScreen(dialog.getByRole('button', { name: 'Close' }));
    await screenshot(page, 'new quiz with a long word in the description');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Discard changes' }).click();
    await expect(dialog).toBeHidden();
  });

  await test.step('the video questions fit, with Save in reach', async () => {
    const dialog = await openVideoQuestions(page, 'Video');
    await expectDialogFits(dialog);
    await expectOnScreen(dialog.getByRole('button', { name: 'Save' }));
    await screenshot(page, 'video questions with a long question');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  await test.step('Edit text fits with a long word in the body', async () => {
    await content.getByRole('button', { name: `Edit ${textTitle}` }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit text' });
    await expect(dialog).toBeVisible();
    await expectDialogFits(dialog);
    await expectOnScreen(dialog.getByRole('button', { name: 'Save' }));
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  await test.step('Remove lesson fits with a long word in the title', async () => {
    await content
      .getByRole('button', { name: `Remove lesson ${longWord}` })
      .click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await expectDialogFits(dialog);
    const cancel = dialog.getByRole('button', { name: 'Cancel' });
    await expect(cancel).toBeVisible();
    await expectOnScreen(cancel);
    // The course is published, so the action reads "Archive lesson".
    const action = dialog.getByRole('button', { name: 'Archive lesson' });
    await expect(action).toBeVisible();
    await expectOnScreen(action);
    await screenshot(page, 'remove lesson with a long word in the title');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });
});

// The instructor portal's pages outside the course editor, with long content:
// course analytics, the course cards, questions, reviews, a submission and
// earnings fit a phone.
test('the instructor pages fit a phone with long content', async ({
  page,
  browser,
}) => {
  await connectLocalStripe();
  const ivy = newUser(longGivenName('Ivy'), ['instructor']);
  const instructor = await apiUserFor(ivy);
  const longWord = 'w'.repeat(70);
  const title = `${uniqueName('E2E phone pages')} ${longWord}`;
  const course = await createPublishedCourseViaApi(
    instructor,
    title,
    undefined,
    { long: true },
  );
  const { courseId } = course;

  // A lesson title and a quiz question with a 70-character word, the content
  // that widens the questions list's meta line and the most-missed table.
  const lessonTitle = `Lesson ${longWord}`;
  const longQuestion = `Why ${longWord}?`;
  await instructor.instructor.lesson.update.mutate({
    courseId,
    moduleId: course.moduleId,
    lessonId: course.lessonId,
    title: lessonTitle,
  });
  const { contentItemId: longQuizId } =
    await instructor.instructor.contentItem.createQuiz.mutate({
      courseId,
      moduleId: course.moduleId,
      lessonId: course.lessonId,
      title: 'Long question',
      questions: [
        {
          questionId: 'q1',
          kind: 'single',
          prompt: textBody(longQuestion),
          options: [
            { optionId: 'a', text: 'Right' },
            { optionId: 'b', text: 'Wrong' },
          ],
        },
      ],
      answerKey: { q1: { correctOptionIds: ['a'] } },
      settings: {
        passMarkPercent: 100,
        attemptsAllowed: 2,
        shuffleOptions: false,
        revealAnswers: 'never',
      },
    });
  const longQuiz = {
    courseId,
    moduleId: course.moduleId,
    lessonId: course.lessonId,
    contentItemId: longQuizId,
  };
  // An item added to a published course starts hidden.
  await instructor.instructor.contentItem.publish.mutate(longQuiz);

  const students: ApiUser[] = [];
  for (const [index, name] of [
    'Ann',
    'Ben',
    'Cat',
    'Dan',
    'Eve',
    'Fay',
  ].entries()) {
    const student = await apiUser(name, ['student']);
    await student.core.course.enrol.mutate({ courseId });
    for (const item of course.texts) {
      await student.core.contentItem.complete.mutate(item);
    }
    const { questionsHash } = await student.core.quiz.view.query(course.quiz);
    await student.core.quiz.submitAttempt.mutate({
      ...course.quiz,
      questionsHash,
      answers: { q1: [index % 2 === 0 ? 'a' : 'b'] },
    });
    const long = await student.core.quiz.view.query(longQuiz);
    await student.core.quiz.submitAttempt.mutate({
      ...longQuiz,
      questionsHash: long.questionsHash,
      answers: { q1: ['b'] },
    });
    await student.core.review.post.mutate({
      courseId,
      rating: 4,
      text: `${'Long review text '.repeat(30)}`.slice(0, 500),
    });
    students.push(student);
  }

  const lesson = {
    courseId,
    moduleId: course.moduleId,
    lessonId: course.lessonId,
  };
  await students[0].core.discussion.ask.mutate({
    ...lesson,
    postId: newPostId(),
    title: `Question ${longWord}`,
    body: 'b'.repeat(500),
  });

  const grader = await createUploadAssignmentCourse(instructor, {
    courseTitle: uniqueName('E2E phone submissions'),
    assignmentTitle: 'Phone assignment',
  });
  const submitter = await apiUserFor(
    newUser(`G${'g'.repeat(39)}`, ['student']),
  );
  await submitter.core.course.enrol.mutate({ courseId: grader.courseId });
  await submitter.core.assignment.submit.mutate(
    await uploadSubmissionFile(
      submitter,
      grader,
      'work.pdf',
      await readFile(WORKSHEET_PDF),
    ),
  );

  // A sale, so the earnings report draws its table: a student buys a priced
  // course of the instructor's on the local Stripe stand-in's hosted page.
  const paidTitle = longName('E2E phone paid');
  const paid = await createPublishedCourseViaApi(
    instructor,
    paidTitle,
    undefined,
    { long: true },
  );
  await instructor.instructor.course.setPrice.mutate({
    courseId: paid.courseId,
    priceAmount: 1999,
    priceCurrency: 'USD',
  });
  const buyer = await browser.newPage();
  await openCourse(buyer, paidTitle);
  await buyer.getByRole('button', { name: 'Sign in to buy' }).click();
  await buyer
    .getByRole('dialog', { name: 'Sign in to buy' })
    .getByRole('link', { name: 'Continue to sign in' })
    .click();
  await signIn(buyer, newUser(longGivenName('Sam'), ['student']));
  await buyer.getByRole('button', { name: 'Buy now' }).click();
  await buyer.waitForURL(/\/stripe\/pay\//);
  await buyer.getByRole('button', { name: 'Pay', exact: true }).click();
  await buyer.waitForURL(/checkout=success/);
  await buyer.close();

  await waitForAnalytics();
  await page.goto(`${PORTALS.instructor}/dashboard`);
  await signIn(page, ivy);
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await expectNoSidewaysScroll(page);

  await test.step('course analytics', async () => {
    await page.goto(`${PORTALS.instructor}/dashboard/${courseId}`);
    await expect(
      page.getByRole('heading', { level: 1, name: title }),
    ).toBeVisible();
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'course analytics at phone width');
  });

  await test.step('the most-missed table scrolls inside a named region at phone width', async () => {
    const card = page.getByRole('article', { name: 'Long question' });
    await expect(card).toContainText('6 students', { timeout: 30_000 });
    await card.getByRole('button', { name: 'Show analysis' }).click();
    const region = card.getByRole('region', {
      name: 'Most-missed questions for Long question',
    });
    await expect(region).toBeVisible();
    await expect(region).toHaveAttribute('tabindex', '0');
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'most-missed table at phone width', {
      fullPage: true,
    });
  });

  await test.step('the most-missed table keeps its figures inside the card at desktop width', async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${PORTALS.instructor}/dashboard/${courseId}`);
    // The title's long word must not widen the page beside the sidebar.
    await expect(
      page.getByRole('heading', { level: 1, name: title }),
    ).toBeVisible();
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'course analytics at desktop width');
    const card = page.getByRole('article', { name: 'Long question' });
    await expect(card).toContainText('6 students', { timeout: 30_000 });
    await card.getByRole('button', { name: 'Show analysis' }).click();
    const table = card.getByRole('table', {
      name: 'Most-missed questions for Long question',
    });
    await expect(table.getByText(longQuestion)).toBeVisible();
    // A word too long for the column breaks inside it, so the figures stay in
    // view.
    for (const name of ['Attempts', 'Misses', 'Miss rate']) {
      const header = table.getByRole('columnheader', { name });
      const [inner, outer] = await Promise.all([
        header.boundingBox(),
        card.boundingBox(),
      ]);
      expect((inner?.x ?? 0) + (inner?.width ?? 0)).toBeLessThanOrEqual(
        (outer?.x ?? 0) + (outer?.width ?? 0),
      );
    }
    await screenshot(page, 'most-missed table at desktop width', {
      fullPage: true,
    });
    await page.setViewportSize(PHONE);
  });

  await test.step('the course cards', async () => {
    for (const path of ['/my-courses', '/']) {
      await page.goto(`${PORTALS.instructor}${path}`);
      await expect(page.getByText(title).first()).toBeVisible();
      await expectNoSidewaysScroll(page);
    }
  });

  await test.step('questions and the open thread', async () => {
    await page.goto(`${PORTALS.instructor}/my-courses/${courseId}/questions`);
    await expect(
      page.getByRole('button', { name: /^Open question/ }),
    ).toBeVisible();
    await expect(page.getByText(lessonTitle).first()).toBeVisible();
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'questions at phone width');
    await page.getByRole('button', { name: /^Open question/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('b'.repeat(500))).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectDialogFits(dialog);
    await screenshot(page, 'thread at phone width');
    await page.keyboard.press('Escape');
  });

  await test.step('reviews', async () => {
    await instructor.instructor.review.respond.mutate({
      courseId,
      reviewerId: students[0].sub,
      text: 'Thanks for the feedback.',
    });
    await page.goto(`${PORTALS.instructor}/my-courses/${courseId}/reviews`);
    await expect(page.getByRole('list').last()).toBeVisible();
    await expectOnScreen(
      page.getByRole('button', { name: /^(Edit|Delete) response/ }),
    );
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'reviews with a response at phone width');
  });

  await test.step('the submissions list and a submission', async () => {
    await openSubmissions(page, grader, 'Phone assignment');
    await expectNoSidewaysScroll(page);
    await openSubmissionReview(page, `G${'g'.repeat(39)}`);
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'submission at phone width');
  });

  await test.step('earnings', async () => {
    await page.goto(`${PORTALS.instructor}/earnings`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Earnings' }),
    ).toBeVisible();
    await expect(
      page.getByRole('table', { name: 'Earnings in USD' }),
    ).toBeVisible({ timeout: 30_000 });
    await expectNoSidewaysScroll(page);
    // A table wider than the phone scrolls in a region the keyboard reaches.
    const region = page.getByRole('region', { name: 'Earnings in USD' });
    await expect(region).toHaveAttribute('tabindex', '0');
    await region.focus();
    await expect(region).toBeFocused();
    await screenshot(page, 'earnings at phone width', { fullPage: true });
    await screenshot(page, 'earnings table scroll region focused');

    // The Orders table scrolls in its own named, focusable region.
    await page.getByRole('button', { name: 'Show orders' }).first().click();
    const orders = page.getByRole('region', { name: /^Orders for / });
    await expect(orders).toHaveAttribute('tabindex', '0');
    await orders.focus();
    await expect(orders).toBeFocused();
    await screenshot(page, 'earnings orders scroll region focused');
  });
});

// The Coupons page: its list rows, and the Create code and Edit limits dialogs.
test('the Coupons page and its dialogs fit a phone', async ({ page }) => {
  const title = longName('E2E phone coupons');
  // The longest code the form takes: 24 characters, A-Z, 0-9 and dashes.
  const code = uniqueCode('P').padEnd(24, 'X');
  await connectLocalPayments();

  await page.goto(`${PORTALS.instructor}/my-courses`);
  await signIn(page, newUser(longGivenName('Cora'), ['instructor']));
  await createCourse(page, { title, summary: 'A course for a phone.' });
  await page.getByLabel('Price', { exact: true }).fill('20');
  await page.getByRole('button', { name: 'Save price' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Coupons', exact: true }).click();
  await expect(page.getByText('No codes yet')).toBeVisible();

  await test.step('the empty page fits', async () => {
    await expectNoSidewaysScroll(page);
    await expectOnScreen(page.getByRole('button', { name: 'Create code' }));
  });

  await test.step('the Create code dialog fits, with its actions on screen', async () => {
    await page.getByRole('button', { name: 'Create code' }).click();
    const dialog = page.getByRole('dialog');
    await expectDialogFits(dialog);
    await expectOnScreen(dialog.getByRole('button', { name: 'Create' }));
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'coupons create dialog at phone width');
    await dialog.getByLabel('Code (optional)').fill(code);
    await dialog.getByLabel('Percent', { exact: true }).fill('10');
    await dialog.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByText(code, { exact: true })).toBeVisible();
  });

  await test.step('a code row keeps its actions on screen', async () => {
    await expectNoSidewaysScroll(page);
    await expectOnScreen(page.getByRole('button', { name: `Delete ${code}` }));
    await expectOnScreen(
      page.getByRole('button', { name: `Edit limits for ${code}` }),
    );
    await screenshot(page, 'coupons list at phone width');
  });

  await test.step('the Edit limits dialog fits', async () => {
    await page.getByRole('button', { name: `Edit limits for ${code}` }).click();
    const dialog = page.getByRole('dialog');
    await expectDialogFits(dialog);
    await expectOnScreen(dialog.getByRole('button', { name: 'Save' }));
    await screenshot(page, 'coupons edit limits at phone width');
  });
});

// The issued certificates list stacks on a phone, with Revoke on screen.
test('the issued certificates list and the Revoke dialog fit a phone', async ({
  page,
}) => {
  const ivy = newUser(longGivenName('Ivy'), ['instructor']);
  const { courseTitle, learnerName } = await createRevokableCertificateViaApi(
    'E2E phone issued certificates',
    await apiUserFor(ivy),
  );

  await page.goto(`${PORTALS.instructor}/my-courses`);
  await signIn(page, ivy);
  await page.getByRole('link', { name: courseTitle }).first().click();
  const row = page.getByRole('row', { name: new RegExp(learnerName) });
  await expect(row).toBeVisible();

  await test.step('the list stacks and Revoke is on screen', async () => {
    await expectNoSidewaysScroll(page);
    await expectOnScreen(row.getByRole('button', { name: /Revoke/ }));
    await screenshot(page, 'issued certificates at phone width');
  });

  await test.step('the Revoke dialog fits', async () => {
    await row.getByRole('button', { name: /Revoke/ }).click();
    const dialog = page.getByRole('dialog');
    await expectDialogFits(dialog);
    await expectOnScreen(
      dialog.getByRole('button', { name: 'Revoke certificate' }),
    );
    await screenshot(page, 'revoke dialog at phone width');
  });
});

// The captions dialog on a phone: its track rows wrap and its form is on screen.
test('the captions dialog fits a phone', async ({ page }) => {
  const ivy = newUser(longGivenName('Ivy'), ['instructor']);
  const video = await createCaptionedVideoViaApi(
    await apiUserFor(ivy),
    longName('E2E phone captions'),
  );

  await page.goto(`${PORTALS.instructor}/my-courses/${video.courseId}`);
  await signIn(page, ivy);
  const dialog = await openCaptionsDialog(page, 'Video');

  await expectDialogFits(dialog);
  await expectNoSidewaysScroll(page);
  await expectOnScreen(dialog.getByRole('button', { name: 'Close' }));
  await screenshot(page, 'captions dialog at phone width');
});

// The dashboard's video questions panel on a phone: rows wrap and the results
// table scrolls inside a focusable region.
test('the video questions panel on the dashboard fits a phone', async ({
  page,
}) => {
  const ivy = newUser(longGivenName('Ivy'), ['instructor']);
  const instructor = await apiUserFor(ivy);
  const video = await createCaptionedVideoViaApi(
    instructor,
    longName('E2E phone video questions'),
  );
  await setVideoQuestionsViaApi(instructor, video, [
    {
      questionId: 'q1',
      prompt: `What is on screen? ${'w'.repeat(70)}`,
      options: ['Colour bars', 'A cat'],
      correct: 0,
      atSeconds: 1,
    },
  ]);
  await publishThroughReview(instructor, video.courseId);
  // The panel shows once someone is enrolled.
  const student = await apiUser('Sam', ['student']);
  await student.core.course.enrol.mutate({ courseId: video.courseId });
  expect(await waitForAnalytics()).toEqual([]);

  await page.goto(`${PORTALS.instructor}/dashboard/${video.courseId}`);
  await signIn(page, ivy);
  const card = page.getByRole('article', { name: 'Video questions' });
  await expectAfterReloads(page, async () => {
    await expect(card).toContainText('1 question', { timeout: 2_000 });
  });

  await test.step('the video row fits', async () => {
    await expectNoSidewaysScroll(page);
    await expectOnScreen(
      card.getByRole('button', { name: /^Show results for / }),
    );
  });

  await test.step('the results table scrolls inside its own region', async () => {
    await card.getByRole('button', { name: /^Show results for / }).click();
    const region = card.getByRole('region', {
      name: /^Question results for /,
    });
    await expect(region).toBeVisible();
    await region.focus();
    await expect(region).toBeFocused();
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'dashboard video questions at phone width');
  });
});

test('a draft course header fits a phone with a long title and Submit for review', async ({
  page,
}) => {
  const ivy = newUser('Ivy', ['instructor']);
  const title = `${uniqueName('E2E phone draft')} ${'d'.repeat(70)}`.slice(-90);
  const { courseId } = await createDraftCourseViaApi(
    await apiUserFor(ivy),
    title,
  );

  await page.goto(`${PORTALS.instructor}/my-courses/${courseId}`);
  await signIn(page, ivy);
  const submit = page.getByRole('button', { name: 'Submit for review' });
  await expect(submit).toBeVisible();
  await expectNoSidewaysScroll(page);
  await expectOnScreen(submit);
  await screenshot(page, 'draft course header at phone width');
});

// An administrator's feedback can be 5,000 characters: the instructor's banner
// caps its height and scrolls the message inside itself, so the editor below it
// is not pushed several screens down.
test('the changes-requested banner fits a phone with 5,000 characters of feedback', async ({
  page,
}) => {
  const ivy = newUser('Ivy', ['instructor']);
  const instructor = await apiUserFor(ivy);
  const title = `${uniqueName('E2E phone feedback')} ${'f'.repeat(70)}`.slice(
    -90,
  );
  const { courseId } = await createDraftCourseViaApi(instructor, title);
  await instructor.instructor.course.submitForReview.mutate({ courseId });
  const admin = await apiUser('Hal', ['admin']);
  const feedback = `${'a'.repeat(70)} ${'x'.repeat(4929)}`;
  await admin.admin.course.requestChanges.mutate({ courseId, feedback });

  await page.goto(`${PORTALS.instructor}/my-courses/${courseId}`);
  await signIn(page, ivy);
  const banner = page.getByTestId('course-review-banner');
  await expect(banner).toBeVisible();
  await expectNoSidewaysScroll(page);

  await test.step('the banner is capped and the message scrolls inside it', async () => {
    const message = banner.getByLabel('Feedback');
    await expect(message).toBeVisible();
    expect(
      await message.evaluate((el) => el.scrollHeight > el.clientHeight),
    ).toBe(true);
    expect(
      await banner.evaluate((el) => el.getBoundingClientRect().height),
    ).toBeLessThan(await page.evaluate(() => innerHeight));
    await message.focus();
    await expect(message).toBeFocused();
    await screenshot(
      page,
      'changes requested banner with 5,000 characters at phone width',
    );
  });
});

// On a touch tablet (no hover, 768px or wider) a content item's Hide, Edit and
// Remove buttons are shown, not faded out until hover (#1773).
test.describe('on a touch tablet', () => {
  test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true });

  test("a content item's Edit button is visible", async ({ page }) => {
    const ivy = newUser('Ivy', ['instructor']);
    const { courseId } = await createDraftCourseViaApi(
      await apiUserFor(ivy),
      uniqueName('E2E tablet item controls'),
    );

    await page.goto(`${PORTALS.instructor}/my-courses/${courseId}`);
    await signIn(page, ivy);
    const edit = page.getByRole('button', { name: 'Edit Reading 1' });
    await expect(edit).toBeVisible();
    await expect(edit).toHaveCSS('opacity', '1');
    await screenshot(page, 'tablet content item controls');
  });
});
