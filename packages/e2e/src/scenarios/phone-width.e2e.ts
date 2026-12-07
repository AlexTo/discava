/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { readFile } from 'node:fs/promises';
import {
  apiUser,
  connectLocalPayments,
  connectLocalStripe,
  createCaptionedVideoViaApi,
  createDraftCourseViaApi,
  createLongTitledCourseViaApi,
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
import {
  chooseCaptionLanguages,
  openCaptionsDialog,
  webVttOf,
} from '../helpers/captions.js';
import { createCategory, setCourseCatalogue } from '../helpers/catalogue.js';
import { createRevokableCertificateViaApi } from '../helpers/certificate.js';
import { createCode, uniqueCode } from '../helpers/coupon.js';
import { newPostId } from '../helpers/discussion.js';
import { WORKSHEET_PDF } from '../helpers/files.js';
import { createFreePreviewCourseViaApi } from '../helpers/free-preview.js';
import { createCourse } from '../helpers/instructor-portal.js';
import { createPricedCourseViaApi } from '../helpers/payment.js';
import { PORTALS } from '../helpers/portals.js';
import { coursePageUrl, setLandingViaApi } from '../helpers/public-pages.js';
import { createReviewedCourse, postReview } from '../helpers/review.js';
import { screenshot } from '../helpers/screenshots.js';
import {
  enrol,
  enrolAndLand,
  expectAfterReloads,
  openCourse,
  searchTranscripts,
  startFirstLesson,
} from '../helpers/student-portal.js';
import { expect, test } from '../helpers/test.js';
import { unsubscribePageUrl } from '../helpers/unsubscribe-link.js';
import {
  longGivenName,
  longName,
  newUser,
  signIn,
  uniqueName,
} from '../helpers/users.js';
import {
  openVideoQuestion,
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

// The student portal on a small phone: pages fit the width, and nothing needed
// is pushed below the first screen.
test.use({ viewport: PHONE });

test('a lesson with long titles fits a phone', async ({ page }) => {
  // The module and lesson titles are long (createLongTitledCourseViaApi). The
  // course title stays short: it shows in the breadcrumb, the header and the
  // enrolled notice, and long there it would push the lesson below the first
  // screen, which this scenario checks. The transcript scenario covers a long
  // course title in the player.
  const title = uniqueName('E2E phone course');
  const instructor = await apiUser('Ivy', ['instructor', 'student']);
  const { lessonTitles } = await createLongTitledCourseViaApi(
    instructor,
    title,
  );

  await openCourse(page, title);
  await enrolAndLand(page, newUser(longGivenName('Pia'), ['student']));
  const lessonHeading = page.getByRole('heading', {
    level: 2,
    name: lessonTitles[0],
  });
  await expect(lessonHeading).toBeVisible();

  await test.step('nothing scrolls sideways, and the outline is closed', async () => {
    await expectNoSidewaysScroll(page);
    const outline = page.getByRole('button', { name: /^Course outline/ });
    await expect(outline).toBeVisible();
    await expect(outline).toHaveAttribute('aria-expanded', 'false');
  });

  await test.step('the lesson starts on the first screen', async () => {
    for (const locator of [
      lessonHeading,
      page.getByText("You're enrolled in"),
    ]) {
      const box = await locator.boundingBox();
      expect(box).not.toBeNull();
      expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(
        PHONE.height,
      );
    }
    await screenshot(
      page,
      'lesson with long module and lesson titles at phone width',
    );
  });

  await test.step('the outline opens and leads to the second lesson', async () => {
    await page.getByRole('button', { name: /^Course outline/ }).click();
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'outline open at phone width');
    await page
      .getByRole('navigation', { name: 'Course outline' })
      .getByRole('link', { name: new RegExp(lessonTitles[1] ?? '') })
      .click();
    const second = page.getByRole('heading', {
      level: 2,
      name: lessonTitles[1],
    });
    await expect(second).toBeVisible();
    // The outline closes again, so the lesson is the first thing on screen.
    await expect(
      page.getByRole('button', { name: /^Course outline/ }),
    ).toHaveAttribute('aria-expanded', 'false');
    const box = await second.boundingBox();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(
      PHONE.height,
    );
    await expectNoSidewaysScroll(page);
  });
});

test('a course page with six section tabs fits a phone and scrolls its tabs', async ({
  page,
}) => {
  const title = longName('E2E phone tabs course');
  const instructor = await apiUser('Ivy', ['instructor']);
  const { courseId } = await createPublishedCourseViaApi(
    instructor,
    title,
    undefined,
    { long: true },
  );
  await setLandingViaApi(instructor, courseId, {
    learningOutcomes: ['Read a wide tab bar'],
    requirements: ['A phone'],
  });

  await page.goto(coursePageUrl(courseId));
  await expect(
    page.getByRole('heading', { level: 1, name: title }),
  ).toBeVisible();
  const tabs = page.getByRole('navigation', { name: 'Course sections' });
  await expect(tabs.getByRole('link')).toHaveCount(6);

  await test.step('the page does not scroll sideways', async () => {
    await expectNoSidewaysScroll(page);
    await screenshot(
      page,
      'course page with a long title and six tabs at phone width',
    );
  });

  await test.step('the last tab can be scrolled into view and clicked', async () => {
    const last = tabs.getByRole('link', { name: 'Reviews' });
    await last.scrollIntoViewIfNeeded();
    await last.click();
    await expect(page).toHaveURL(`${coursePageUrl(courseId)}#reviews`);
    await expectNoSidewaysScroll(page);
  });
});

test('search and the user menu work on a phone for an instructor-student', async ({
  page,
}) => {
  const title = longName('E2E phone search course');
  const instructor = await apiUser('Ivy', ['instructor', 'student']);
  await createPublishedCourseViaApi(instructor, title, undefined, {
    long: true,
  });

  await page.goto(PORTALS.student);
  await page.getByRole('link', { name: 'Sign in' }).click();
  await signIn(page, newUser(longGivenName('Ines'), ['instructor', 'student']));
  const menuButton = page.getByRole('button', { name: 'Open user menu' });
  await expect(menuButton).toBeVisible();

  await test.step('the top bar fits and the user menu is fully visible', async () => {
    await expectNoSidewaysScroll(page);
    const box = await menuButton.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(PHONE.width);
  });

  await test.step('the search box shows what is typed and the suggestions are wide', async () => {
    const search = page.getByRole('combobox', { name: 'Search courses' });
    await search.fill(title.slice(0, 20));
    const suggestions = page.getByRole('listbox', {
      name: 'Course suggestions',
    });
    await expect(suggestions).toBeVisible();
    expect((await search.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(
      150,
    );
    expect(
      (await suggestions.boundingBox())?.width ?? 0,
    ).toBeGreaterThanOrEqual(320);
    await screenshot(page, 'search suggestions at phone width');
    await search.fill('');
  });

  await test.step('the user menu starts with My Learning, then Instructor', async () => {
    await menuButton.click();
    const items = page.getByRole('menuitem');
    await expect(items.nth(0)).toHaveText('My Learning');
    await expect(items.nth(1)).toHaveText('Instructor');
    await screenshot(page, 'user menu at phone width');
  });
});

test('search results come first on a phone, with the filters collapsed', async ({
  page,
}) => {
  const title = longName('E2E phone filter course');
  const instructor = await apiUser('Ivy', ['instructor']);
  const category = await createCategory(uniqueName('E2E phone category'));
  const { courseId } = await createPublishedCourseViaApi(
    instructor,
    title,
    undefined,
    { long: true },
  );
  await setCourseCatalogue(courseId, {
    categoryId: category.categoryId,
    level: 'beginner',
    language: 'en',
    durationHours: 3,
    tags: [uniqueName('phonetag').toLowerCase()],
  });

  const expectResultsFirst = async () => {
    const card = page.getByRole('link', { name: new RegExp(title) }).first();
    await expect(card).toBeVisible();
    const box = await card.boundingBox();
    expect(box?.y ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(
      PHONE.height,
    );
    await expectNoSidewaysScroll(page);
    await expect(
      page.getByRole('button', { name: /^Filters/ }),
    ).toHaveAttribute('aria-expanded', 'false');
  };

  await test.step('a search for the course shows it on the first screen', async () => {
    // The index follows the table's stream by up to a few seconds.
    await page.goto(
      `${PORTALS.student}/search?query=${encodeURIComponent(title)}`,
    );
    await expectAfterReloads(page, async () => {
      await expect(
        page.getByRole('link', { name: new RegExp(title) }),
      ).toBeVisible({
        timeout: 2_000,
      });
    });
    await expectResultsFirst();
    await screenshot(page, 'search results at phone width');
  });

  await test.step('the category page shows it on the first screen', async () => {
    await page.goto(`${PORTALS.student}/category/${category.slug}`);
    await expectResultsFirst();
  });

  await test.step('the home page and the course catalogue fit a phone', async () => {
    await page.goto(PORTALS.student);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'home page at phone width');
    await page.goto(`${PORTALS.student}/courses`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'course catalogue at phone width');
  });

  await test.step('the not-found page and its links fit a phone', async () => {
    await page.goto(`${PORTALS.student}/no-such-page`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Page not found' }),
    ).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectOnScreen(
      page.getByRole('link', { name: 'Go to the home page' }),
    );
    await expectOnScreen(page.getByRole('link', { name: 'Search courses' }));
    await screenshot(page, 'page not found at phone width');
  });

  await test.step('the category chips on /courses stay in one scrolling row', async () => {
    await page.goto(`${PORTALS.student}/courses`);
    const chips = page
      .getByRole('group', { name: 'Course categories' })
      .getByRole('link');
    await expect(chips.first()).toBeVisible();
    const tops = await chips.evaluateAll((els) =>
      els.map((el) => Math.round(el.getBoundingClientRect().top)),
    );
    expect(new Set(tops).size).toBe(1);
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'category chips in one row at phone width');
  });

  await test.step('the filters open on request', async () => {
    await page.goto(
      `${PORTALS.student}/search?query=${encodeURIComponent(title)}`,
    );
    await page.getByRole('button', { name: /^Filters/ }).click();
    await expect(
      page.getByRole('checkbox', { name: /^Beginner/ }),
    ).toBeVisible();
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'filters open at phone width');
    await page.getByRole('checkbox', { name: /^Beginner/ }).click();
    await page.getByRole('button', { name: /^Filters/ }).click();
    await expect(
      page.getByRole('button', { name: 'Filters, 1 active' }),
    ).toBeVisible();
    await screenshot(page, 'collapsed filters with a summary at phone width');
  });

  await test.step('a 70-character word does not push the page sideways', async () => {
    await page.goto(`${PORTALS.student}/search?query=${'a'.repeat(70)}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
});

test('a long description does not make a tall card on a phone', async ({
  page,
}) => {
  const scope = uniqueName('phonecards').toLowerCase();
  const instructor = await apiUser('Ivy', ['instructor']);
  const longTitle = longName('E2E phone long description');
  const shortTitle = longName('E2E phone short description');
  const long = await createPublishedCourseViaApi(
    instructor,
    longTitle,
    'A long description of the course. '.repeat(15).slice(0, 500),
    { long: true },
  );
  const short = await createPublishedCourseViaApi(
    instructor,
    shortTitle,
    'One line.',
    { long: true },
  );
  await setCourseCatalogue(long.courseId, { tags: [scope] });
  await setCourseCatalogue(short.courseId, { tags: [scope] });

  await page.goto(
    `${PORTALS.student}/search?${new URLSearchParams({ tags: JSON.stringify([scope]) })}`,
  );
  const card = (title: string) =>
    page.locator('[data-slot="card"]').filter({ hasText: title });
  await expectAfterReloads(page, async () => {
    await expect(card(longTitle)).toBeVisible({ timeout: 2_000 });
    await expect(card(shortTitle)).toBeVisible({ timeout: 2_000 });
  });
  const tall = await card(longTitle).boundingBox();
  const small = await card(shortTitle).boundingBox();
  expect(tall?.height).toBeLessThanOrEqual((small?.height ?? 0) * 1.5);
  await expectNoSidewaysScroll(page);
  await screenshot(page, 'course cards at phone width');

  await card(longTitle).getByRole('link', { name: longTitle }).click();
  await expect(page).toHaveURL(new RegExp(`/learn/${long.courseId}`));
  await expect(
    page.getByRole('heading', { level: 2, name: 'About this course' }),
  ).toBeVisible();
  await expectNoSidewaysScroll(page);
  await screenshot(page, 'course page about section at phone width', {
    fullPage: true,
  });
});

test('the caption languages card fits a phone and each checkbox is one target', async ({
  page,
}) => {
  const title = longName('E2E phone caption course');

  await page.goto(`${PORTALS.instructor}/my-courses`);
  await signIn(page, newUser(longGivenName('Tess'), ['instructor']));
  await createCourse(page, {
    title,
    summary: `A course for a phone. ${'s'.repeat(70)}`,
  });
  const card = page.getByRole('region', { name: 'Caption languages' });
  await expect(card.getByRole('checkbox').first()).toBeVisible();

  await test.step('nothing scrolls sideways', async () => {
    await expectNoSidewaysScroll(page);
    await screenshot(
      page,
      'caption languages under a long title at phone width',
    );
  });

  await test.step('a checkbox and its label touch, and both are at least 24px', async () => {
    const box = card.getByRole('checkbox').first();
    const label = card.locator(`label[for="${await box.getAttribute('id')}"]`);
    const [boxRect, labelRect] = await Promise.all([
      box.boundingBox(),
      label.boundingBox(),
    ]);
    expect(boxRect?.width ?? 0).toBeGreaterThanOrEqual(16);
    expect(labelRect?.height ?? 0).toBeGreaterThanOrEqual(24);
    const gap =
      (labelRect?.x ?? 0) - ((boxRect?.x ?? 0) + (boxRect?.width ?? 0));
    expect(gap).toBeLessThanOrEqual(1);
  });

  await test.step('choosing languages saves and still fits', async () => {
    await chooseCaptionLanguages(page, title, ['Spanish']);
    await expectNoSidewaysScroll(page);
  });
});

test('transcript search results fit a phone, even for a 70-character word', async ({
  page,
}) => {
  const title = longName('E2E phone transcript course');
  const instructor = await apiUser('Ivy', ['instructor']);
  const video = await createCaptionedVideoViaApi(
    instructor,
    title,
    `Long video ${'v'.repeat(70)}`,
  );
  const word = uniqueName('nebula').replace(/[^a-z0-9]/gi, '');
  const target =
    await instructor.instructor.contentItem.captionUploadUrl.mutate(video);
  const response = await fetch(target.url, {
    method: 'PUT',
    headers: target.headers,
    body: webVttOf([
      { start: 0, end: 2, text: 'Welcome to this lesson' },
      { start: 2, end: 3, text: `and now ${word} ${'y'.repeat(70)}` },
    ]),
  });
  expect(response.ok).toBe(true);
  await instructor.instructor.contentItem.attachCaption.mutate({
    ...video,
    uploadId: target.uploadId,
    language: 'en-US',
  });
  await publishThroughReview(instructor, video.courseId);

  await openCourse(page, title);
  await enrol(page, newUser(longGivenName('Pia'), ['student']));

  await test.step('the search box fits the top of the player', async () => {
    await expectNoSidewaysScroll(page);
    await searchTranscripts(page, word);
  });

  await test.step('the results fit, with the long word wrapped', async () => {
    const result = page
      .getByRole('list', { name: 'Search results' })
      .getByRole('link');
    await expectAfterReloads(page, async () => {
      await expect(result).toHaveCount(1, { timeout: 5_000 });
    });
    await expectNoSidewaysScroll(page);
    await screenshot(
      page,
      'transcript results under a long title at phone width',
    );
    await expect(result).toContainText('v'.repeat(70));
  });

  await test.step('a 70-character query does not push the page sideways', async () => {
    await searchTranscripts(page, 'a'.repeat(70));
    await expect(page.getByText(/No moments match/).first()).toBeVisible();
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'transcript search empty at phone width');
  });
});

test('the course home and the Up next lines fit a phone with long names', async ({
  page,
}) => {
  const instructor = await apiUser('Ivy', ['instructor']);
  const title = uniqueName('E2E phone enrolled');
  const { courseId } = await createPublishedCourseViaApi(
    instructor,
    title,
    'A long description of the course. '.repeat(15).slice(0, 500),
    { long: true },
  );

  await openCourse(page, title);
  await enrolAndLand(page, newUser(longGivenName('Una'), ['student']));

  await test.step('the course home fits a phone', async () => {
    await page.goto(`${PORTALS.student}/learn/${courseId}/home`);
    await expect(
      page.getByRole('heading', { level: 2, name: 'About this course' }),
    ).toBeVisible();
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'course home with long names at phone width', {
      fullPage: true,
    });
  });

  await test.step('the Up next line on the home page and My Learning fits a phone', async () => {
    for (const [path, name] of [
      ['/', 'home page up next at phone width'],
      ['/my-learning', 'my learning up next at phone width'],
    ] as const) {
      await page.goto(`${PORTALS.student}${path}`);
      await expectAfterReloads(page, async () => {
        await expect(page.getByText(/Up next · Module 1/).first()).toBeVisible({
          timeout: 2_000,
        });
      });
      await expectNoSidewaysScroll(page);
      await screenshot(page, name);
    }
  });
});

test('a free preview lesson fits a phone and has its own title', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const instructor = await apiUser('Ivy', ['instructor']);
  const title = longName('E2E phone free preview');
  const { courseId, open, openTitle } = await createFreePreviewCourseViaApi(
    instructor,
    title,
    { long: true },
  );

  await page.goto(
    `${PORTALS.student}/learn/${courseId}/preview/${open.lessonId}`,
  );
  await expect(
    page.getByRole('heading', { level: 1, name: openTitle }),
  ).toBeVisible();

  await test.step('the page is titled lesson first, then course', async () => {
    await expect(page).toHaveTitle(
      new RegExp(`^${openTitle} · .*E2E phone free preview`),
    );
  });

  await test.step('nothing scrolls sideways', async () => {
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'free preview with long titles at phone width', {
      fullPage: true,
    });
  });

  await test.step('a lesson that is not a preview says so and fits too', async () => {
    await page.goto(
      `${PORTALS.student}/learn/${courseId}/preview/not-a-lesson`,
    );
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: 'This preview is no longer available.',
      }),
    ).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
});

test('the free preview outline row and file fit a phone with long names', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const instructor = await apiUser('Ivy', ['instructor']);
  const openTitle = `Open ${'w'.repeat(70)}`;
  const { courseId, open } = await createFreePreviewCourseViaApi(
    instructor,
    uniqueName('E2E phone free preview long'),
    { openTitle, fileName: `${'f'.repeat(70)}.pdf` },
  );

  await test.step('the outline row wraps its title and badge', async () => {
    await page.goto(`${PORTALS.student}/learn/${courseId}`);
    const row = page.getByRole('listitem').filter({ hasText: openTitle });
    await expect(row.getByRole('link', { name: openTitle })).toBeVisible();
    await expect(row.getByText('Free preview', { exact: true })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'outline free preview row with a long title');
  });

  await test.step('the preview and its file name fit', async () => {
    await page.goto(
      `${PORTALS.student}/learn/${courseId}/preview/${open.lessonId}`,
    );
    await expect(
      page.getByRole('heading', { level: 1, name: openTitle }),
    ).toBeVisible();
    await expect(page.getByText(`${'f'.repeat(70)}.pdf`)).toBeVisible();
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'free preview with a long file name', {
      fullPage: true,
    });
  });
});

test('the enrolled and Leave course dialogs fit a phone with a long course title', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const instructor = await apiUser('Ivy', ['instructor']);
  const title = longName('E2E phone enrol dialogs');
  const { courseId, open } = await createFreePreviewCourseViaApi(
    instructor,
    title,
  );
  await page.goto(`${PORTALS.student}/my-learning`);
  await signIn(page, newUser(longGivenName('Pia'), ['student']));

  await test.step("the You're enrolled dialog fits", async () => {
    await page.goto(
      `${PORTALS.student}/learn/${courseId}/preview/${open.lessonId}`,
    );
    await page.getByRole('button', { name: 'Enrol now' }).click();
    const dialog = page.getByRole('dialog', { name: "You're enrolled" });
    await expectDialogFits(dialog);
    await expectOnScreen(
      dialog.getByRole('link', { name: 'Start this lesson' }),
    );
    await screenshot(page, 'enrolled dialog at phone width');
    await dialog.getByRole('link', { name: 'Start this lesson' }).click();
    await page.waitForURL(/\/lesson\/[0-9a-f-]+$/);
  });

  await test.step('the Leave course dialog fits, and Cancel returns focus', async () => {
    await page.goto(coursePageUrl(courseId));
    const leave = page.getByRole('button', { name: 'Leave course' });
    await leave.click();
    const dialog = page.getByRole('dialog', { name: 'Leave course' });
    await expectDialogFits(dialog);
    await expectOnScreen(dialog.getByRole('button', { name: 'Leave course' }));
    await screenshot(page, 'leave course dialog at phone width');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(leave).toBeFocused();
  });

  await test.step('My Learning fits with the long-titled course', async () => {
    await page.goto(`${PORTALS.student}/my-learning`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'My Learning' }),
    ).toBeVisible();
    await expect(page.getByText(title).first()).toBeVisible();
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'my learning with a long course title', {
      fullPage: true,
    });
  });
});

test('the coupon field and the refund dialog fit a phone with a long course title', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await connectLocalStripe();
  const instructor = await apiUser('Ivy', ['instructor']);
  const { courseId } = await createPricedCourseViaApi(
    instructor,
    longName('E2E phone coupon refund'),
    2000,
  );
  const { code } = await createCode(instructor, courseId, { percent: 50 });
  await page.goto(`${PORTALS.student}/my-learning`);
  await signIn(page, newUser(longGivenName('Pia'), ['student']));
  await page.goto(coursePageUrl(courseId));

  await test.step('the code field and the price with a code fit', async () => {
    await page.getByRole('button', { name: 'Have a code?' }).click();
    const field = page.getByLabel('Discount code');
    await expect(field).toBeFocused();
    await expectNoSidewaysScroll(page);
    await expectOnScreen(page.getByRole('button', { name: 'Apply' }));
    await screenshot(page, 'coupon field at phone width');
    await field.fill(code);
    await page.getByRole('button', { name: 'Apply' }).click();
    const remove = page.getByRole('button', { name: 'Remove code' });
    await expect(remove).toBeFocused();
    await expectNoSidewaysScroll(page);
    await expectOnScreen(remove);
    // With a code the buy button names the total.
    await expectOnScreen(page.getByRole('button', { name: 'Pay $10.00' }));
    await screenshot(page, 'price with a code at phone width');
  });

  await test.step('the refund dialog fits, and Cancel returns focus', async () => {
    await page.getByRole('button', { name: 'Pay $10.00' }).click();
    await page.waitForURL(/\/stripe\/pay\//);
    await page.getByRole('button', { name: 'Pay', exact: true }).click();
    await page.waitForURL(/\/learn\/[0-9a-f-]+\/(lesson\/[0-9a-f-]+|home)$/, {
      timeout: 30_000,
    });
    await page.goto(coursePageUrl(courseId));
    const refund = page.getByRole('button', { name: 'Request a refund' });
    await refund.click();
    const dialog = page.getByRole('dialog', { name: 'Request a refund' });
    await expect(dialog).toContainText('refunded only once');
    await expectDialogFits(dialog);
    await expectOnScreen(
      dialog.getByRole('button', { name: 'Request refund' }),
    );
    await screenshot(page, 'refund dialog at phone width');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(refund).toBeFocused();
  });
});

test('a video question fits a phone for a student, with long text', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const instructor = await apiUser('Ivy', ['instructor']);
  const video = await createCaptionedVideoViaApi(
    instructor,
    longName('E2E phone asked question'),
  );
  const prompt = `What is on screen? ${'w'.repeat(70)}`;
  await setVideoQuestionsViaApi(instructor, video, [
    {
      questionId: 'q1',
      prompt,
      options: ['Colour bars', `A cat ${'c'.repeat(70)}`],
      correct: 0,
      atSeconds: 1,
    },
  ]);
  await publishThroughReview(instructor, video.courseId);

  await page.goto(coursePageUrl(video.courseId));
  await enrol(page, newUser(longGivenName('Sam'), ['student']));
  await startFirstLesson(page);
  await page
    .getByRole('group', { name: 'Video player' })
    .getByRole('button', { name: 'Play', exact: true })
    .click();

  const question = openVideoQuestion(page);
  await expect(question).toBeVisible({ timeout: 15_000 });
  await expect(question).toContainText(prompt);
  await expectNoSidewaysScroll(page);
  await expectOnScreen(question.getByRole('button', { name: 'Submit answer' }));
  await expectTargetAtLeast24(
    question.getByRole('radio', { name: 'Colour bars' }),
  );
  await screenshot(page, 'video question at phone width');
});

test('the certificate page fits a phone with a long course title', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const { certificateId, courseTitle, learnerName } =
    await createRevokableCertificateViaApi('E2E phone verify');

  await page.goto(`${PORTALS.student}/certificates/${certificateId}`);
  await expect(
    page.getByRole('heading', { level: 1, name: learnerName }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 2, name: courseTitle }),
  ).toBeVisible();
  await expectNoSidewaysScroll(page);
  await screenshot(page, 'certificate verification with a long course title', {
    fullPage: true,
  });
});

test('an instructor profile fits a phone with a 60-character name', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const instructor = await apiUser('Ivy', ['instructor']);
  const displayName = 'I'.repeat(60);
  const handle = `ivy-${Date.now().toString(36)}`;
  await createFreePreviewCourseViaApi(
    instructor,
    uniqueName('E2E phone profile'),
  );
  const { version } = await instructor.instructor.profile.get.query();
  await instructor.instructor.profile.update.mutate({
    version,
    displayName,
    handle,
    headline: `Teaches ${'h'.repeat(90)}`,
  });

  await page.goto(`${PORTALS.student}/instructors/${handle}`);
  await expect(
    page.getByRole('heading', { level: 1, name: displayName }),
  ).toBeVisible();
  await expectNoSidewaysScroll(page);
  await screenshot(page, 'instructor profile with a long name and headline', {
    fullPage: true,
  });
});

test('the unsubscribe page fits a phone, and focus follows its button', async ({
  page,
}) => {
  const token = new URL(
    unsubscribePageUrl(
      uniqueName('e2e-phone-unsubscribe').replace(/ /g, '-'),
      'assignment.returned',
    ),
  ).searchParams.get('token');
  await page.goto(`${PORTALS.student}/unsubscribe?token=${token}`);
  await expect(
    page.getByRole('heading', { level: 1, name: /^Stop .* emails\?$/ }),
  ).toBeVisible();
  await expectNoSidewaysScroll(page);
  await expectTargetAtLeast24(
    page.getByRole('button', { name: 'Stop these emails' }),
  );
  await screenshot(page, 'unsubscribe at phone width');

  await page.getByRole('button', { name: 'Stop these emails' }).click();
  const stopped = page.getByRole('heading', {
    level: 1,
    name: /any more\.$/,
  });
  await expect(stopped).toBeFocused();
  await expectNoSidewaysScroll(page);
  await screenshot(page, 'unsubscribe after stopping at phone width');
});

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
    await content.scrollIntoViewIfNeeded();
    await screenshot(page, 'course editor at phone width', { fullPage: true });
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
    await expectDialogFits(dialog);
    await expectOnScreen(dialog.getByRole('button', { name: 'Save quiz' }));
    await screenshot(page, 'quiz builder at phone width');
    await page.keyboard.press('Escape');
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
  });
});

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
    await screenshot(page, 'admin categories at phone width');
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
    await expect(page.getByLabel('Course')).toHaveValue(courseId);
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
    await expect(page.getByLabel('Course')).toHaveValue('');
    await page
      .getByLabel('Course')
      .selectOption({ label: `${title} · 2 ratings` });
    await expect(page).toHaveURL(`${PORTALS.admin}/reviews?course=${courseId}`);
    await expect(page.getByText('Clear and well paced.')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Course')).toHaveValue(courseId);
    await expect(page.getByText('Clear and well paced.')).toBeVisible();
    await screenshot(page, 'admin reviews restored after a reload');
    await page.goBack();
    await expect(page.getByLabel('Course')).toHaveValue('');
    await expect(page.getByText('Clear and well paced.')).toBeHidden();
    await screenshot(page, 'admin reviews after Back, no course chosen');
  });

  await test.step('a certificate with long names and notes fits, with Revoke on screen', async () => {
    await page.goto(`${PORTALS.admin}/certificates?id=${certificateId}`);
    await expect(page.getByLabel('Certificate ID')).toHaveValue(certificateId);
    await expect(page.getByText(courseTitle, { exact: false })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectOnScreen(page.getByRole('button', { name: 'Revoke' }));
    await screenshot(page, 'admin certificate at phone width', {
      fullPage: true,
    });
  });

  await test.step('the certificate looked up comes back on reload, and Back returns to the one before', async () => {
    await page.goto(`${PORTALS.admin}/certificates`);
    await page.getByLabel('Certificate ID').fill(certificateId);
    await page.getByRole('button', { name: 'Look up' }).click();
    await expect(page).toHaveURL(
      `${PORTALS.admin}/certificates?id=${certificateId}`,
    );
    await page.reload();
    await expect(page.getByLabel('Certificate ID')).toHaveValue(certificateId);
    await expect(page.getByText(courseTitle, { exact: false })).toBeVisible();
    await screenshot(page, 'admin certificate restored after a reload');
    await page.goBack();
    await expect(page.getByLabel('Certificate ID')).toHaveValue('');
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

  const students = [];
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

  await test.step('the most-missed table keeps Misses and Miss rate inside the card at desktop width', async () => {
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
    for (const name of ['Misses', 'Miss rate']) {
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
    await page.goto(`${PORTALS.instructor}/my-courses/${courseId}/reviews`);
    await expect(page.getByRole('list').last()).toBeVisible();
    await expectNoSidewaysScroll(page);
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
    await screenshot(page, 'earnings at phone width', { fullPage: true });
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
