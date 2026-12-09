/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { apiUser, createPublishedCourseViaApi } from '../helpers/api.js';
import { PORTALS } from '../helpers/portals.js';
import { screenshot } from '../helpers/screenshots.js';
import { expect, test } from '../helpers/test.js';
import { newUser, signIn, uniqueName } from '../helpers/users.js';

// The admin home page lists every area, and an address with no page says so
// and leads back home.
test('the admin home page leads to every area, and a missing page leads home', async ({
  page,
}) => {
  await page.goto(PORTALS.admin);
  await signIn(page, newUser('Hana', ['admin']));

  const areas = [
    { title: 'Categories', path: '/categories', heading: 'Categories' },
    { title: 'Reviews', path: '/reviews', heading: 'Reviews' },
    { title: 'Certificates', path: '/certificates', heading: 'Certificates' },
    { title: 'Payments', path: '/payments', heading: 'Payments' },
    { title: 'Branding', path: '/settings/branding', heading: 'Branding' },
    {
      title: 'Notification settings',
      path: '/settings/notifications',
      heading: 'Notification settings',
    },
  ];
  const titles: Record<string, string> = {
    '/': 'Home · Discava',
    '/categories': 'Categories · Discava',
    '/reviews': 'Reviews · Discava',
    '/certificates': 'Certificates · Discava',
    '/payments': 'Payments · Discava',
    '/settings/branding': 'Branding · Settings · Discava',
    '/settings/notifications': 'Notification settings · Settings · Discava',
  };

  await test.step('the home page has a card for each area', async () => {
    await expect(
      page.getByRole('heading', { level: 1, name: 'Admin' }),
    ).toBeVisible();
    for (const { title } of areas) {
      await expect(
        page.getByRole('main').getByRole('link', { name: title }),
      ).toBeVisible();
    }
    await expect(page).toHaveTitle(titles['/']);
    await screenshot(page, 'admin home with six cards');
  });

  await test.step('Categories says what it is waiting for while its list loads', async () => {
    // Held, not failed: the list request answers once the screenshot is taken.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(/localhost:2025\/.*category\.list/, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(`${PORTALS.admin}/categories`);
    // The screen's own announcement region is empty and always present.
    const loading = page
      .getByRole('status')
      .filter({ hasText: 'Loading the categories…' });
    await expect(loading).toBeVisible();
    await screenshot(page, 'admin categories loading');
    release();
    // Unrouting while the held request is in flight would make its
    // `route.continue()` fail, so wait for the list to arrive first.
    await expect(loading).toHaveCount(0);
    await page.unroute(/localhost:2025\/.*category\.list/);
  });

  await test.step('Try again on a failed Courses list does not leave focus on the body', async () => {
    const listCalls = /localhost:2025\/.*course\.list/;
    await page.route(listCalls, (route) => route.abort('connectionfailed'));
    await page.goto(`${PORTALS.admin}/courses?state=published`);
    const alert = page.getByRole('alert').filter({
      hasText: "Couldn't load the courses",
    });
    await expect(alert).toBeVisible();
    await screenshot(page, 'admin courses failed to load, with Try again');
    await page.unroute(listCalls);
    await alert.getByRole('button', { name: 'Try again' }).click();
    await expect(alert).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.tagName))
      .not.toBe('BODY');
    await screenshot(
      page,
      'admin courses after Try again, focus on the heading',
    );
  });

  await test.step('a title search with no match on the queue reads as a sentence', async () => {
    await page.goto(`${PORTALS.admin}/courses?title=zzzqx-no-such-course`);
    await expect(
      page.getByText(
        'No courses waiting for review have a title containing "zzzqx-no-such-course".',
      ),
    ).toBeVisible();
    await screenshot(page, 'admin courses queue with no title match');
  });

  await test.step('a pasted certificate link is reduced to its ID before the lookup', async () => {
    await page.goto(`${PORTALS.admin}/certificates`);
    await page
      .getByLabel('Certificate link or ID')
      .fill('https://discava.app/certificates/ZZZZ-ZZZZ-ZZZZ-ZZZZ');
    await page.getByRole('button', { name: 'Look up' }).click();
    await expect(page).toHaveURL(/\/certificates\?id=ZZZZ-ZZZZ-ZZZZ-ZZZZ$/);
    await expect(page.getByLabel('Certificate link or ID')).toHaveValue(
      'ZZZZ-ZZZZ-ZZZZ-ZZZZ',
    );
    await expect(page.getByText('No certificate has this ID')).toBeVisible();
    await screenshot(page, 'admin certificates after pasting a link');
  });

  await test.step('a course that does not exist says so, keeps "Course" as its crumb and offers no retry', async () => {
    const missingId = '01a24e08-0000-7000-8000-000000000000';
    await page.goto(`${PORTALS.admin}/courses/${missingId}`);
    await expect(page.getByText('No course has this ID')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(
      0,
    );
    await expect(
      page.getByRole('link', { name: 'Back to courses' }),
    ).toBeVisible();
    const crumbs = page.getByRole('navigation', { name: /breadcrumb/i });
    await expect(crumbs.getByText('Course', { exact: true })).toBeVisible();
    await expect(crumbs).not.toContainText(missingId);
    await screenshot(page, 'admin course that does not exist');
  });

  await test.step('a reviews link to a course that does not exist offers another course, not a retry', async () => {
    await page.goto(
      `${PORTALS.admin}/reviews?course=01a24e08-0000-7000-8000-000000000000`,
    );
    await expect(page.getByText('No course has this ID')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(
      0,
    );
    await expect(
      page.getByRole('link', { name: 'Choose another course' }),
    ).toBeVisible();
    await screenshot(page, 'admin reviews for a course that does not exist');
  });

  for (const { title, path, heading } of areas) {
    await test.step(`the ${title} card opens its page`, async () => {
      await page.goto(PORTALS.admin);
      await page.getByRole('main').getByRole('link', { name: title }).click();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(
        page.getByRole('heading', { level: 1, name: heading }),
      ).toBeVisible();
      await expect(page).toHaveTitle(titles[path]);
    });
  }

  await test.step('an address with no page says so and leads home', async () => {
    await page.goto(`${PORTALS.admin}/no-such-page`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Page not found' }),
    ).toBeVisible();
    await expect(page).toHaveTitle('Page not found · Discava');
    await screenshot(page, 'admin page not found');
    await page.getByRole('link', { name: 'Go to the home page' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Admin' }),
    ).toBeVisible();
  });
});

// With the keyboard alone, focus stays on the row an action changed.
test('renaming and archiving a category keep focus on that row', async ({
  page,
}) => {
  const first = uniqueName('Keyboard rename');
  const renamed = `${first} renamed`;
  const second = uniqueName('Keyboard archive');
  const row = (name: string) => page.getByRole('row').filter({ hasText: name });

  await page.goto(`${PORTALS.admin}/categories`);
  await signIn(page, newUser('Kay', ['admin']));
  await expect(
    page.getByRole('heading', { level: 1, name: 'Categories' }),
  ).toBeVisible();
  for (const name of [first, second]) {
    await page.getByLabel('New category name').fill(name);
    await page.getByRole('button', { name: 'Add category' }).click();
    await expect(row(name)).toBeVisible();
  }

  await test.step('Rename, type, Enter leaves focus on that row’s Rename', async () => {
    await row(first)
      .getByRole('button', { name: `Rename ${first}` })
      .focus();
    await page.keyboard.press('Enter');
    await expect(page.getByLabel(`New name for ${first}`)).toBeFocused();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(renamed);
    await page.keyboard.press('Enter');
    await expect(row(renamed)).toBeVisible();
    await expect(
      row(renamed).getByRole('button', { name: `Rename ${renamed}` }),
    ).toBeFocused();
  });

  await test.step('archiving leaves focus on that row’s Rename', async () => {
    await row(second)
      .getByRole('button', { name: `Archive ${second}` })
      .focus();
    await page.keyboard.press('Enter');
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Archive' })
      .click();
    await expect(row(second)).toContainText('Archived');
    await expect(
      row(second).getByRole('button', { name: `Rename ${second}` }),
    ).toBeFocused();
    await screenshot(page, 'categories after keyboard rename and archive');
  });
});

// A problem with the add form is shown under its field, and the field has focus.
test('adding a category with an empty or taken name explains it beside the field', async ({
  page,
}) => {
  const name = uniqueName('Duplicate category');
  const field = page.getByLabel('New category name');

  await page.goto(`${PORTALS.admin}/categories`);
  await signIn(page, newUser('Dee', ['admin']));
  await expect(
    page.getByRole('heading', { level: 1, name: 'Categories' }),
  ).toBeVisible();

  await test.step('an empty name is refused on submit', async () => {
    await page.getByRole('button', { name: 'Add category' }).click();
    await expect(
      page.getByText('Enter a name for the category.'),
    ).toBeVisible();
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute('aria-invalid', 'true');
  });

  await test.step('a name that exists is refused under the field', async () => {
    await field.fill(name);
    await page.getByRole('button', { name: 'Add category' }).click();
    await expect(page.getByRole('row').filter({ hasText: name })).toBeVisible();
    await field.fill(name);
    await page.getByRole('button', { name: 'Add category' }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: "Couldn't add the category" }),
    ).toBeVisible();
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await screenshot(page, 'duplicate category name beside the add field');
  });
});

// A typed reason is lost only by Cancel: Escape asks first.
test('Escape on Remove review with a reason typed asks before discarding', async ({
  page,
}) => {
  const title = uniqueName('E2E discard guard');
  const instructor = await apiUser('Ivy', ['instructor']);
  const { courseId } = await createPublishedCourseViaApi(instructor, title);
  const student = await apiUser('Sam', ['student']);
  await student.core.course.enrol.mutate({ courseId });
  await student.core.review.post.mutate({
    courseId,
    rating: 1,
    text: 'Rude words about the instructor.',
  });

  await page.goto(`${PORTALS.admin}/reviews`);
  await signIn(page, newUser('Cara', ['admin']));
  await page.getByLabel('Find a course by title').fill(title);
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('link', { name: `${title} 1 rating` }).click();
  await expect(
    page.getByRole('heading', { name: `Reviews of ${title}` }),
  ).toBeVisible();
  await screenshot(page, 'Reviews found by title, the course named');
  await page.getByRole('button', { name: /^Remove .* review$/ }).click();
  await page.getByLabel('Reason').fill('Abusive language');

  await page.keyboard.press('Escape');
  await expect(page.getByText('Discard unsaved changes?')).toBeVisible();
  await screenshot(page, 'Escape on Remove review asks to discard the reason');

  await page.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page.getByLabel('Reason')).toHaveValue('Abusive language');
});

// "Back to courses" returns to the list the admin came from, not the queue.
test('Back to courses keeps the state and title the list was filtered by', async ({
  page,
}) => {
  const title = uniqueName('E2E back to list');
  const instructor = await apiUser('Ivy', ['instructor']);
  await createPublishedCourseViaApi(instructor, title);

  await page.goto(`${PORTALS.admin}/courses?state=published`);
  await signIn(page, newUser('Cara', ['admin']));
  await page.getByLabel('Find by title').fill(title);
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('link', { name: title }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: title }),
  ).toBeVisible();
  await screenshot(page, 'admin course opened from the Published list');
  await expect(
    page.getByRole('list', { name: 'Course links' }).getByRole('listitem'),
  ).toHaveCount(2);
  await screenshot(
    page,
    'reviews link and learner link as separate items of one list',
  );
  await page.getByRole('link', { name: 'Back to courses' }).click();

  await expect(page).toHaveURL(/\/courses\?state=published&title=/);
  await expect(page.getByLabel('Show')).toHaveValue('published');
  await expect(page.getByRole('link', { name: title })).toBeVisible();
  await screenshot(
    page,
    'admin Published list kept its filter after Back to courses',
  );
});
