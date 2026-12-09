/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { createRouter } from '@tanstack/react-router';
import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { routeTree } from '../routeTree.gen';
import {
  ApiError,
  type Handler,
  renderWithCoreApi,
} from '../test/render-with-core-api';

// The rule (packages/websites/CLAUDE.md): every page has exactly one h1, in
// every state, with the page's own name in the tab title. RouteAnnouncer
// focuses the h1 after navigation, so a loading or error branch without one
// is silent to a screen reader. Each route below is opened with the query that
// fills it loading, failed and loaded.

const AT = '2026-10-01T00:00:00.000Z';
const course = {
  courseId: 'course-1',
  title: 'Linear Algebra',
  description: 'Vectors and matrices.',
  status: 'published',
  createdAt: AT,
  updatedAt: AT,
  modules: [],
};
const facets = {
  categories: [],
  tags: [],
  levels: [],
  languages: [],
  durationBands: [],
};

const loaded: Record<string, Handler> = {
  'course.publicList': () => ({ items: [course] }),
  'course.publicSearch': () => ({ items: [], cursor: null, facets }),
  'course.publicView': () => course,
  'course.myEnrolment': () => null,
  'course.myEnrolments': () => ({
    items: [],
    nextCursor: null,
    counts: { active: 0, completed: 0 },
    enrolledCourseIds: [],
  }),
  'certificate.myCertificates': () => [],
  'category.list': () => [],
  'category.bySlug': () => ({
    id: 'cat-1',
    name: 'Science',
    slug: 'science',
    status: 'active',
  }),
  'instructorProfile.publicView': () => ({
    handle: 'gil',
    displayName: 'Gil Strang',
    courses: [],
  }),
  'review.summary': () => ({
    count: 0,
    average: 0,
    stars: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
  }),
  'review.list': () => ({ items: [], cursor: null }),
  'notification.preferences': () => [],
  'notification.list': () => ({ items: [], cursor: null }),
  'notification.unreadCount': () => ({ count: 0 }),
  'certificate.verify': () => ({
    status: 'valid',
    statement: ['Completed all 3 items of the course.'],
    certificateId: 'ABCD',
    learnerName: 'Ada',
    courseTitle: 'Linear Algebra',
    completedAt: AT,
    completedOn: '1 October 2026',
  }),
};

const never = () => new Promise(() => {});
const fails = () => {
  throw new ApiError('INTERNAL_SERVER_ERROR', 'Boom');
};

type State = 'loading' | 'error' | 'loaded';
const STATES: State[] = ['loading', 'error', 'loaded'];

interface Case {
  path: string;
  // The page's own name, which its tab title starts with in every state: a
  // string, or one per state when the name comes from the data.
  title: string | Record<State, string>;
  // The procedures the page waits on; each goes loading or failed.
  queries: string[];
  signedIn?: boolean;
  // The states to try. @default all; a page whose answers are too large to
  // fake here is tried loading and failed only.
  states?: State[];
  // States that don't follow the rule yet, each with the issue that fixes it.
  // The test then expects the failure, so fixing the page makes it ask for
  // the entry's removal.
  known?: Partial<Record<State, string>>;
}

const CASES: Case[] = [
  {
    path: '/',
    title: 'Home',
    queries: ['course.publicList'],
  },
  {
    path: '/',
    title: 'Home',
    queries: ['course.myEnrolments'],
    signedIn: true,
  },
  {
    path: '/courses',
    title: 'Browse courses',
    queries: ['course.publicList'],
  },
  {
    path: '/search?query=algebra',
    title: 'Search',
    queries: ['course.publicSearch'],
  },
  {
    path: '/category/science',
    title: { loading: 'Category', error: 'Category', loaded: 'Science' },
    queries: ['category.bySlug'],
  },
  {
    path: '/instructors/gil',
    title: { loading: 'Instructor', error: 'Instructor', loaded: 'Gil Strang' },
    queries: ['instructorProfile.publicView'],
  },
  {
    path: '/learn/course-1',
    title: { loading: 'Course', error: 'Course', loaded: 'Linear Algebra' },
    queries: ['course.publicView'],
  },
  {
    path: '/certificates/ABCD',
    title: 'Certificate',
    queries: ['certificate.verify'],
  },
  {
    path: '/my-learning',
    title: 'My Learning',
    queries: ['course.myEnrolments'],
    signedIn: true,
  },
  {
    path: '/settings/notifications',
    title: 'Notification settings',
    queries: ['notification.preferences'],
    signedIn: true,
  },
  {
    path: '/learn/course-1/home',
    title: { loading: 'Course', error: 'Course', loaded: 'Linear Algebra' },
    queries: ['course.view', 'course.myEnrolment'],
    signedIn: true,
    states: ['loading', 'error'],
  },
  {
    path: '/learn/course-1/search',
    title: 'Search',
    queries: ['course.view', 'course.myEnrolment'],
    signedIn: true,
    states: ['loading', 'error'],
  },
  {
    path: '/learn/course-1/start',
    title: { loading: 'Course', error: 'Course', loaded: 'Linear Algebra' },
    queries: ['course.publicView'],
    signedIn: true,
    states: ['loading', 'error'],
  },
  {
    path: '/learn/course-1/lesson/lesson-1',
    title: 'Lesson',
    queries: ['course.view', 'course.myEnrolment'],
    signedIn: true,
    states: ['loading', 'error'],
  },
  {
    path: '/learn/course-1/preview/lesson-1',
    title: 'Free preview',
    queries: ['course.publicView'],
    signedIn: true,
    states: ['loading', 'error'],
  },
];

const open = (testCase: Case, state: State) =>
  renderWithCoreApi(null, {
    routeTree,
    path: testCase.path,
    signedIn: testCase.signedIn ?? false,
    handlers: {
      ...loaded,
      ...Object.fromEntries(
        testCase.queries.map((query) => [
          query,
          state === 'loading'
            ? never
            : state === 'error'
              ? fails
              : loaded[query],
        ]),
      ),
    } as Record<string, Handler>,
    runtimeConfig: { apis: { CoreApi: 'http://core-api.test' } },
  });

describe.each(CASES)('$path (signed in: $signedIn)', (testCase) => {
  it.each(testCase.states ?? STATES)(
    'has one h1 and its own title while %s',
    async (state) => {
      document.title = '';
      open(testCase, state);
      const name =
        typeof testCase.title === 'string'
          ? testCase.title
          : testCase.title[state];
      // The title is asserted for a known state too: only the h1 may be missing.
      await waitFor(() => expect(document.title.startsWith(name)).toBe(true));
      const oneH1 = () =>
        waitFor(() =>
          expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1),
        );
      if (testCase.known?.[state]) {
        await expect(
          oneH1(),
          `${testCase.path} while ${state} now has its h1: remove it from \`known\``,
        ).rejects.toThrow();
      } else {
        await oneH1();
        // Not just present for a moment: still the only one once things settle.
        expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      }
    },
  );
});

// RouteAnnouncer only looks for the h1 for a few seconds after navigation, so
// a page that swaps its h1 for another when the data arrives leaves focus on
// <body> after a slow load. The loading h1 must be the loaded one.
describe('/learn/course-1/home', () => {
  it('keeps focus on the same h1 when the course arrives', async () => {
    let resolveCourse: (value: unknown) => void = () => {};
    renderWithCoreApi(null, {
      routeTree,
      path: '/learn/course-1/home',
      signedIn: true,
      handlers: {
        ...loaded,
        'course.view': () =>
          new Promise((resolve) => {
            resolveCourse = resolve;
          }),
        'course.myEnrolment': () => null,
      },
      runtimeConfig: { apis: { CoreApi: 'http://core-api.test' } },
    });
    const heading = await screen.findByRole('heading', { level: 1 });
    expect(heading).toHaveTextContent('Course');
    heading.tabIndex = -1;
    heading.focus();
    // What RouteAnnouncer does to the h1 it focuses.
    heading.classList.add('focus-visible:outline-none', 'outline-none');
    expect(heading).toHaveFocus();

    resolveCourse(course);
    await waitFor(() => expect(heading).toHaveTextContent('Linear Algebra'));
    expect(screen.getAllByRole('heading', { level: 1 })).toEqual([heading]);
    expect(heading).toHaveFocus();
    // React rewrote its class attribute; the focused title must not get a ring.
    expect(heading).toHaveClass('outline-none', 'focus-visible:outline-none');
  });
});

describe('/unsubscribe', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const replies: Record<State, () => Promise<Response>> = {
    loading: never as () => Promise<Response>,
    error: async () => new Response('{}', { status: 500 }),
    loaded: async () =>
      new Response(
        JSON.stringify({ type: 'assignment.graded', name: 'Graded work' }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
  };
  it.each(STATES)('has one h1 and its own title while %s', async (state) => {
    vi.stubGlobal('fetch', vi.fn(replies[state]));
    document.title = '';
    renderWithCoreApi(null, {
      routeTree,
      path: '/unsubscribe?token=abc.def',
      signedIn: false,
      runtimeConfig: { apis: { CoreApi: 'http://core-api.test/' } },
      handlers: { 'course.publicList': () => ({ items: [] }) },
    });
    await waitFor(() =>
      expect(document.title.startsWith('Unsubscribe')).toBe(true),
    );
    const oneH1 = () =>
      waitFor(() =>
        expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1),
      );
    await oneH1();
  });
});

// A route nobody listed would never be rendered, so a loading or error branch
// without an h1 would pass. Every route in the tree is a case above, or is
// skipped here with the reason.
const SKIPPED: Record<string, string> = {
  '/unsubscribe':
    'its own describe below: the token is read by fetch, not tRPC',
  '/signin': 'redirect only; its h1 is checked in -page-titles.test.tsx',
  '/certificates/$certificateId/linkedin':
    'redirect only: it sends the owner on to LinkedIn',
};

const routesOf = () => Object.keys(createRouter({ routeTree }).routesByPath);

const opens = (route: string, path: string) => {
  const wanted = route.split('/');
  const got = path.replace(/[?#].*$/, '').split('/');
  return (
    wanted.length === got.length &&
    wanted.every((segment, i) => segment.startsWith('$') || segment === got[i])
  );
};

describe('every route', () => {
  it('has a case or a reason to skip it', () => {
    const missing = routesOf().filter(
      (route) =>
        !(route in SKIPPED) && !CASES.some(({ path }) => opens(route, path)),
    );
    expect(
      missing,
      'add each route to CASES in this file, or to SKIPPED with the reason',
    ).toEqual([]);
  });

  it('skips only routes that exist and have no case', () => {
    const routes = routesOf();
    const skipped = Object.keys(SKIPPED);
    expect(skipped.filter((route) => !routes.includes(route))).toEqual([]);
    expect(
      skipped.filter((route) => CASES.some(({ path }) => opens(route, path))),
    ).toEqual([]);
  });
});
