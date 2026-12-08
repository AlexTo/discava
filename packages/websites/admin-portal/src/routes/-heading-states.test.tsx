/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { ApiError, type Handler } from '@discava/common-web-utils/testing';
import { createRouter } from '@tanstack/react-router';
import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { routeTree } from '../routeTree.gen';
import { renderRoute } from '../test/render-routes';

// The rule (packages/websites/CLAUDE.md): every page has exactly one h1, in
// every state, with the page's own name in the tab title. RouteAnnouncer
// focuses the h1 after navigation, so a loading or error branch without one
// is silent to a screen reader. Each route is opened with every procedure it
// calls loading, failed and answered.

const never = () => new Promise(() => {});
const fails = () => {
  throw new ApiError('INTERNAL_SERVER_ERROR', 'Boom');
};
// Answers every procedure the same way, whatever its name.
const everything = (handler: Handler) =>
  new Proxy({} as Record<string, Handler>, { get: () => handler });

type State = 'loading' | 'error' | 'loaded';
const STATES: State[] = ['loading', 'error', 'loaded'];

interface Case {
  path: string;
  // What its tab title starts with.
  title: string;
  // What the route's procedures return once loaded, by name.
  loaded: Record<string, Handler>;
  // States that don't follow the rule yet, each with the issue that fixes it.
  // The test then expects the failure, so fixing the page makes it ask for
  // the entry's removal.
  known?: Partial<Record<State, string>>;
}

// What the layout asks for on every page.
const layout: Record<string, Handler> = {
  'notification.unreadCount': () => ({ count: 0 }),
  'branding.get': () => ({
    brand: {
      name: null,
      showNameBesideLogo: true,
      colour: null,
      logoKey: null,
      iconKey: null,
      shareImageKey: null,
    },
    revision: 0,
    changed: null,
  }),
};

const CASES: Case[] = [
  {
    path: '/',
    title: 'Home',
    loaded: {
      'category.list': () => [],
      'course.queueSummary': () => ({ waiting: 0, oldestSubmittedAt: null }),
    },
  },
  { path: '/certificates', title: 'Certificates', loaded: {} },
  {
    path: '/payments',
    title: 'Payments',
    loaded: {
      'payment.status': () => ({ state: 'not-connected', changes: [] }),
      'payment.refundFailures': () => ({ failures: [] }),
    },
  },
  {
    path: '/reviews',
    title: 'Reviews',
    loaded: { 'review.courses': () => ({ items: [] }) },
  },
  {
    path: '/courses',
    title: 'Courses',
    loaded: { 'course.list': () => ({ items: [], cursor: null }) },
  },
  {
    path: '/courses/3f2b8c1e-5a47-4d0e-9b61-0c2d7e9a1f34',
    title: 'Course',
    loaded: {
      'course.get': () => ({
        courseId: '3f2b8c1e-5a47-4d0e-9b61-0c2d7e9a1f34',
        title: 'Course',
        state: 'draft',
        takenDown: false,
        instructorNames: [],
        priceAmount: 0,
        updatedAt: '2026-11-21T10:00:00.000Z',
        description: '',
        moduleCount: 0,
        lessonCount: 0,
        itemCount: 0,
        wasPublished: false,
        teachesCourse: false,
        history: [],
      }),
    },
  },
  { path: '/settings/branding', title: 'Branding', loaded: {} },
  {
    path: '/settings/notifications',
    title: 'Notification settings',
    loaded: { 'notification.preferences': () => [] },
  },
  {
    path: '/categories',
    title: 'Categories',
    loaded: { 'category.list': () => [] },
  },
];

const handlersFor = (testCase: Case, state: State) =>
  state === 'loading'
    ? everything(never)
    : state === 'error'
      ? everything(fails)
      : { ...layout, ...testCase.loaded };

describe.each(CASES)('$path', (testCase) => {
  it.each(STATES)('has one h1 and its own title while %s', async (state) => {
    document.title = '';
    const handlers = handlersFor(testCase, state);
    const { calls } = renderRoute(testCase.path, handlers);
    // The title is asserted for a known state too: only the h1 may be missing.
    await waitFor(() =>
      expect(document.title.startsWith(testCase.title)).toBe(true),
    );
    const oneH1 = () =>
      waitFor(() =>
        expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1),
      );
    if (testCase.known?.[state]) {
      await expect(
        oneH1(),
        `${testCase.path} while ${state} now has its h1: remove it from \`known\``,
      ).rejects.toThrow();
      return;
    }
    await oneH1();
    if (state === 'loaded') {
      // Every procedure the page called has an answer, so this is the loaded
      // page and not a failed one.
      await waitFor(() => expect(calls.length).toBeGreaterThan(1));
      expect(calls.filter(({ path }) => !(path in handlers))).toEqual([]);
    }
  });
});

// A route nobody listed would never be rendered, so a loading or error branch
// without an h1 would pass. Every route in the tree is a case above, or is
// skipped here with the reason.
const SKIPPED: Record<string, string> = {};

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
