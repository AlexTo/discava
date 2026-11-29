/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

// Holds a pull request that adds a portal route without a step in
// packages/e2e/src/scenarios/phone-width.e2e.ts, which the portals' rules
// (packages/websites/CLAUDE.md) require. A route is covered when a
// `page.goto` in that file opens it; a route that can't or needn't be opened
// there is in ALLOW_LIST, with its reason.

export const PORTALS = ['admin', 'instructor', 'student'] as const;
export type Portal = (typeof PORTALS)[number];

export const SCENARIO_PATH = 'packages/e2e/src/scenarios/phone-width.e2e.ts';
export const routeTreePath = (portal: Portal) =>
  `packages/websites/${portal}-portal/src/routeTree.gen.ts`;
// What the pull request must touch for the check to run.
export const WATCHED_PATHS = [
  SCENARIO_PATH,
  ...PORTALS.map(routeTreePath),
  'packages/tooling/agent/src/phone-width-coverage',
];

export interface AllowedRoute {
  portal: Portal;
  /** The route's full path as routeTree.gen.ts has it, without a trailing slash. */
  route: string;
  /** Why the route has no phone-width step. Name the issue that will add it. */
  reason: string;
}

/** Routes with no step in phone-width.e2e.ts, each with its reason. */
export const ALLOW_LIST: AllowedRoute[] = [
  {
    portal: 'student',
    route: '/unsubscribe',
    reason: 'no phone-width step yet (#1310)',
  },
  {
    portal: 'student',
    route: '/certificates/$certificateId',
    reason: 'certificate verification has no phone-width step yet (#1310)',
  },
  {
    portal: 'instructor',
    route: '/my-courses/$courseId/coupons',
    reason: 'Coupons has no phone-width step yet (#1311)',
  },
  {
    portal: 'student',
    route: '/signin',
    reason: 'redirect only: it sends the visitor to the sign-in provider',
  },
  {
    portal: 'instructor',
    route: '/signin',
    reason: 'redirect only: it sends the visitor to the sign-in provider',
  },
  {
    portal: 'student',
    route: '/certificates/$certificateId/linkedin',
    reason: 'redirect only: it sends the owner on to LinkedIn',
  },
  {
    portal: 'student',
    route: '/learn/$courseId',
    reason:
      'reached by clicking through from the course page in "a lesson with long titles", not by a goto',
  },
  {
    portal: 'student',
    route: '/learn/$courseId/home',
    reason:
      'reached by clicking through in "a lesson with long titles", not by a goto',
  },
  {
    portal: 'student',
    route: '/learn/$courseId/lesson/$lessonId',
    reason:
      'reached by clicking through in "a lesson with long titles", not by a goto',
  },
  {
    portal: 'student',
    route: '/learn/$courseId/start',
    reason: 'no phone-width step yet',
  },
  {
    portal: 'student',
    route: '/learn/$courseId/search',
    reason:
      'reached through the transcript search box in "transcript search results fit a phone", not by a goto',
  },
  {
    portal: 'student',
    route: '/instructors/$handle',
    reason: 'no phone-width step yet',
  },
  {
    portal: 'student',
    route: '/my-learning',
    reason: 'no phone-width step yet',
  },
  {
    portal: 'student',
    route: '/settings/notifications',
    reason: 'no phone-width step yet',
  },
  {
    portal: 'instructor',
    route: '/settings/notifications',
    reason: 'no phone-width step yet',
  },
  {
    portal: 'instructor',
    route: '/profile',
    reason: 'no phone-width step yet',
  },
  {
    portal: 'instructor',
    route: '/my-courses/$courseId/assignments/$contentItemId/submissions',
    reason: 'no phone-width step yet',
  },
  {
    portal: 'instructor',
    route:
      '/my-courses/$courseId/assignments/$contentItemId/submissions/$userId',
    reason:
      'reached by clicking through in "the submission review subtitle wraps a long assignment title", not by a goto',
  },
  {
    portal: 'admin',
    route: '/',
    reason: 'no phone-width step yet',
  },
  {
    portal: 'admin',
    route: '/settings/notifications',
    reason: 'no phone-width step yet',
  },
];

// A route's full paths from `fullPaths:` in routeTree.gen.ts. TanStack
// Router writes an index route with a trailing slash; the page is the same.
export const routesOf = (routeTree: string): string[] => {
  const block = /fullPaths:((?:\s*\|\s*'[^']*')+)/.exec(routeTree)?.[1];
  if (block === undefined) {
    throw new Error('routeTree.gen.ts has no `fullPaths` list to read');
  }
  const paths = [...block.matchAll(/'([^']*)'/g)].map((found) => `${found[1]}`);
  return [...new Set(paths.map(normalise))].sort();
};

const normalise = (path: string) => {
  const trimmed = path.replace(/[?#].*$/, '').replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
};

const argumentOf = (source: string, open: number) => {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '(') {
      depth++;
    } else if (source[i] === ')' && --depth === 0) {
      return source.slice(open + 1, i);
    }
  }
  return source.slice(open + 1);
};

/**
 * The page each `page.goto` opens, as `portal` and path with every
 * `${…}` hole written `*`. A goto whose path isn't a literal after
 * `${PORTALS.x}` (a variable, a helper's result) opens nothing we can name.
 */
export const visitedPaths = (scenario: string) =>
  [...scenario.matchAll(/page\.goto\(/g)].flatMap(
    ({ index }): { portal: Portal; path: string }[] => {
      const argument = argumentOf(scenario, index + 'page.goto'.length);
      const match =
        /^\s*`?\$\{PORTALS\.(\w+)\}((?:[^`$]|\$\{[^}]*\})*)`?\s*(?:,|$)/.exec(
          argument,
        ) ?? /^\s*PORTALS\.(\w+)\s*(?:,|$)/.exec(argument);
      const portal = match?.[1] as Portal | undefined;
      if (!portal || !PORTALS.includes(portal)) {
        return [];
      }
      const path = (match?.[2] ?? '').replace(/\$\{[^}]*\}/g, '*');
      if (path !== '' && !path.startsWith('/')) {
        return [];
      }
      return [{ portal, path: normalise(path) }];
    },
  );

// A route's `$param` segment matches any one segment a goto has.
const opens = (route: string, path: string) => {
  const wanted = route.split('/');
  const got = path.split('/');
  return (
    wanted.length === got.length &&
    wanted.every((segment, i) => segment.startsWith('$') || segment === got[i])
  );
};

export interface Missing {
  portal: Portal;
  route: string;
}

export const findMissing = (
  routes: Record<Portal, string[]>,
  scenario: string,
  allowList: AllowedRoute[] = ALLOW_LIST,
): Missing[] => {
  const visited = visitedPaths(scenario);
  return PORTALS.flatMap((portal) =>
    routes[portal]
      .filter(
        (route) =>
          !visited.some((v) => v.portal === portal && opens(route, v.path)) &&
          !allowList.some((a) => a.portal === portal && a.route === route),
      )
      .map((route) => ({ portal, route })),
  );
};

/** Allow-list entries that no longer name a route, or that a step now covers. */
export const findStale = (
  routes: Record<Portal, string[]>,
  scenario: string,
  allowList: AllowedRoute[] = ALLOW_LIST,
): string[] => {
  const visited = visitedPaths(scenario);
  return allowList.flatMap(({ portal, route }) => {
    if (!routes[portal].includes(route)) {
      return [`${portal} ${route} is not a route any more`];
    }
    return visited.some((v) => v.portal === portal && opens(route, v.path))
      ? [`${portal} ${route} has a step now`]
      : [];
  });
};

export const failureMessage = (missing: Missing[], stale: string[]) =>
  [
    ...missing.map(
      ({ portal, route }) =>
        `The ${portal} portal's ${route} has no step in ${SCENARIO_PATH}. Add a \`page.goto(\`\${PORTALS.${portal}}${route}\`)\` followed by \`expectNoSidewaysScroll(page)\` (and \`expectOnScreen\` / \`expectDialogFits\` for rows of controls or a dialog), or add the route to ALLOW_LIST in packages/tooling/agent/src/phone-width-coverage/check.ts with the reason it has none.`,
    ),
    ...stale.map(
      (entry) =>
        `ALLOW_LIST in packages/tooling/agent/src/phone-width-coverage/check.ts: ${entry}. Remove its entry.`,
    ),
  ].join('\n');
