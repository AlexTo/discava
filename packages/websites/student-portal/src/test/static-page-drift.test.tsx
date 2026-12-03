/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { resolveBrand } from '@discava/common-branding/brand';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { PageContext } from '../../../../apis/core-api/src/page-renderer/page.js';
import { renderCoursePage } from '../../../../apis/core-api/src/page-renderer/render-course.js';
import { renderProfilePage } from '../../../../apis/core-api/src/page-renderer/render-profile.js';
import { routeTree } from '../routeTree.gen';
import { PUBLIC_MEDIA_URL, renderWithCoreApi } from './render-with-core-api';

// plan.md P5, and FR-012 of specs/20261118-223240-public-course-pages: the
// page renderer's static page and the React page it hands over to show the
// same text above the fold, so nothing moves or changes when the app takes
// over. Each case renders both from the same data and compares the text of the
// top bar, the breadcrumbs, the header and the footer. A change to one side
// that isn't made to the other fails here. (Classes are not compared; the
// frame-by-frame check on a deployed stage covers what the eye sees.)

const context: PageContext = {
  host: 'learn.test',
  allowIndexing: true,
  mediaUrl: (key) => (key ? `${PUBLIC_MEDIA_URL}${key}` : undefined),
  defaultImageUrl: 'https://learn.test/og-default.png',
  brand: resolveBrand(undefined, PUBLIC_MEDIA_URL),
};

// The text a reader sees. Decoration (`aria-hidden`) is left out: a course
// without an image has a coloured icon in the app and a plain block here. So
// is `hidden` text: the static page keeps a closed module's lessons for
// crawlers, where the app doesn't draw them.
const text = (element: Element | null | undefined): string => {
  const copy = element?.cloneNode(true) as Element | undefined;
  for (const decoration of copy?.querySelectorAll(
    '[aria-hidden="true"], [hidden]',
  ) ?? []) {
    decoration.remove();
  }
  return (copy?.textContent ?? '').replace(/\s+/g, ' ').trim();
};

// What the visitor reads above the fold on either page, from the part of the
// document the page filled in. `header` is the top bar and the profile's
// header is found as the `main`'s.
const aboveTheFold = (root: ParentNode) => ({
  topBar: text(root.querySelector('body > header, div > header')),
  searchPlaceholder: root
    .querySelector('input[type="search"]')
    ?.getAttribute('placeholder'),
  breadcrumbs: text(root.querySelector('nav[aria-label="breadcrumb"]')),
  title: text(root.querySelector('h1')),
  footer: text(root.querySelector('footer')),
});

const staticPage = (root: string) => {
  const holder = document.createElement('div');
  holder.innerHTML = root;
  return holder;
};

const course = {
  courseId: 'course-1',
  title: 'Linear Algebra',
  description: 'Vectors, matrices and the four subspaces.',
  status: 'published' as const,
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
  priceAmount: 4900,
  priceCurrency: 'USD',
  refundWindowDays: 14,
  refundProgressLimitPercent: 50,
  preview: { durationSeconds: 95 },
  learningOutcomes: ['Solve linear systems'],
  requirements: ['Comfort with high-school algebra'],
  level: 'intermediate',
  language: 'en',
  durationHours: 12,
  instructors: [{ handle: 'gil', displayName: 'Gil Strang' }],
  modules: [
    {
      moduleId: 'module-1',
      courseId: 'course-1',
      title: 'Ax = b',
      order: 1,
      createdAt: '',
      updatedAt: '',
      lessons: [
        {
          lessonId: 'lesson-1',
          moduleId: 'module-1',
          courseId: 'course-1',
          title: 'The geometry of linear equations',
          kind: 'lesson' as const,
          freePreview: false,
          order: 1,
          createdAt: '',
          updatedAt: '',
        },
      ],
    },
  ],
};

const summary = {
  count: 0,
  stars: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
};

const profile = {
  handle: 'gil',
  displayName: 'Gil Strang',
  headline: 'Professor of mathematics',
  bio: 'First paragraph.\n\nSecond paragraph.',
  courses: [
    { courseId: 'course-1', title: 'Linear Algebra', ratingCount: 0 },
    {
      courseId: 'course-2',
      title: 'Calculus',
      ratingAverage: 4.25,
      ratingCount: 3,
    },
  ],
};

describe('the static page and the interactive page', () => {
  it.each([
    ['a priced course', course],
    [
      'a free course without a preview, level or duration',
      {
        ...course,
        priceAmount: 0,
        preview: undefined,
        level: undefined,
        language: undefined,
        durationHours: undefined,
      },
    ],
    [
      'a course without outcomes, whose modules show in the first screen',
      {
        ...course,
        description: 'Vectors and matrices.\n\nThen the four subspaces.',
        learningOutcomes: [],
        requirements: [],
        modules: [
          ...course.modules,
          {
            ...course.modules[0]!,
            moduleId: 'module-2',
            title: 'Spaces',
            order: 2,
            lessons: [
              {
                ...course.modules[0]!.lessons[0]!,
                lessonId: 'lesson-2',
                moduleId: 'module-2',
                title: 'Column space',
                kind: 'assignment' as const,
                freePreview: true,
              },
            ],
          },
        ],
      },
    ],
  ])('show the same course header for %s', async (_name, data) => {
    const page = renderCoursePage(context, {
      course: data,
      summary,
      reviews: { items: [], cursor: null },
    });
    const { container } = renderWithCoreApi(null, {
      routeTree,
      path: '/learn/course-1',
      signedIn: false,
      handlers: { 'course.publicView': () => data },
    });
    await screen.findByRole('heading', { level: 1, name: data.title });

    const expected = staticPage(page.root);
    expect(aboveTheFold(container)).toEqual(aboveTheFold(expected));
    // The title, price and key facts, which are the page's own content.
    const header = (root: ParentNode) =>
      text(root.querySelector('main > section:first-of-type'));
    expect(header(container)).toBe(header(expected));
    // The tabs that jump to the sections below.
    const tabs = (root: ParentNode) =>
      text(root.querySelector('nav[aria-label="Course sections"]'));
    expect(tabs(container)).toBe(tabs(expected));
    // The sections down to the curriculum, which can show in the first screen
    // when the header is short.
    for (const id of ['outcomes', 'about', 'requirements', 'modules']) {
      const section = (root: ParentNode) =>
        text(root.querySelector(`section#${id}`));
      expect(section(container), id).toBe(section(expected));
    }
  });

  it('show the same instructor header', async () => {
    const page = renderProfilePage(context, profile);
    const { container } = renderWithCoreApi(null, {
      routeTree,
      path: '/instructors/gil',
      signedIn: false,
      handlers: { 'instructorProfile.publicView': () => profile },
    });
    await screen.findByRole('heading', { level: 1, name: 'Gil Strang' });

    const expected = staticPage(page.root);
    expect(aboveTheFold(container)).toEqual(aboveTheFold(expected));
    const header = (root: ParentNode) =>
      text(root.querySelector('main > header'));
    expect(header(container)).toBe(header(expected));
    // The course cards, which start in the first screen.
    const courses = (root: ParentNode) =>
      text(root.querySelector('section[aria-labelledby="instructor-courses"]'));
    expect(courses(container)).toBe(courses(expected));
  });

  it('fails when one side changes alone', async () => {
    const page = renderProfilePage(context, profile);
    const { container } = renderWithCoreApi(null, {
      routeTree,
      path: '/instructors/gil',
      signedIn: false,
      handlers: { 'instructorProfile.publicView': () => profile },
    });
    await screen.findByRole('heading', { level: 1, name: 'Gil Strang' });

    const drifted = staticPage(page.root.replace('Sign in', 'Log in'));
    expect(aboveTheFold(container)).not.toEqual(aboveTheFold(drifted));
  });
});
