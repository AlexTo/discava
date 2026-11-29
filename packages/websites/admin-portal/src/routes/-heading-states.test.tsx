/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { ApiError, type Handler } from '@discava/common-web-utils/testing';
import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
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
    loaded: { 'category.list': () => [] },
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
    const run = async () => {
      document.title = '';
      const handlers = handlersFor(testCase, state);
      const { calls } = renderRoute(testCase.path, handlers);
      await waitFor(() =>
        expect(document.title.startsWith(testCase.title)).toBe(true),
      );
      await waitFor(() =>
        expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1),
      );
      if (state === 'loaded') {
        // Every procedure the page called has an answer, so this is the loaded
        // page and not a failed one.
        await waitFor(() => expect(calls.length).toBeGreaterThan(1));
        expect(calls.filter(({ path }) => !(path in handlers))).toEqual([]);
      }
    };
    if (testCase.known?.[state]) {
      await expect(
        run(),
        `${testCase.path} while ${state} now has its h1: remove it from \`known\``,
      ).rejects.toThrow();
    } else {
      await run();
    }
  });
});
