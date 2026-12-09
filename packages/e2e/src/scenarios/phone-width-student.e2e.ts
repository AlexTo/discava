/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  apiUser,
  connectLocalStripe,
  createCaptionedVideoViaApi,
  createLongTitledCourseViaApi,
  createPublishedCourseViaApi,
  publishThroughReview,
} from '../helpers/api.js';
import { chooseCaptionLanguages, webVttOf } from '../helpers/captions.js';
import { createCategory, setCourseCatalogue } from '../helpers/catalogue.js';
import { createRevokableCertificateViaApi } from '../helpers/certificate.js';
import { createCode } from '../helpers/coupon.js';
import { createFreePreviewCourseViaApi } from '../helpers/free-preview.js';
import { createCourse } from '../helpers/instructor-portal.js';
import { createPricedCourseViaApi } from '../helpers/payment.js';
import { PORTALS } from '../helpers/portals.js';
import { coursePageUrl, setLandingViaApi } from '../helpers/public-pages.js';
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
  setVideoQuestionsViaApi,
} from '../helpers/video-questions.js';
import {
  expectDialogFits,
  expectNoSidewaysScroll,
  expectOnScreen,
  expectTargetAtLeast24,
  PHONE,
} from '../helpers/viewport.js';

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

  await test.step('at the limit, the disabled languages say why', async () => {
    const limitMessage = card.getByText(
      /^\d+ of \d+ languages chosen\. Untick one to choose another\.$/,
    );
    // Tick every box still enabled until the limit is reached.
    for (const box of await card.getByRole('checkbox').all()) {
      if (await limitMessage.isVisible()) break;
      if (await box.isEnabled()) await box.check();
    }
    await expect(limitMessage).toBeVisible();
    await expect(
      card.getByRole('checkbox', { disabled: true }).first(),
    ).toBeVisible();
    await expect(card.getByRole('list')).toHaveAccessibleDescription(
      await limitMessage.innerText(),
    );
    await expectNoSidewaysScroll(page);
    await screenshot(page, 'caption languages at the limit at phone width');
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
    await expectTargetAtLeast24(
      page.getByRole('link', { name: 'Course page' }),
    );
    await screenshot(page, 'course home Course page link at phone width');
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
