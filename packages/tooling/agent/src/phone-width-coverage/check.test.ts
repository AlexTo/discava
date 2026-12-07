/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ALLOW_LIST,
  failureMessage,
  findMissing,
  findStale,
  PORTALS,
  type Portal,
  routesOf,
  routeTreePath,
  SCENARIO_PATHS,
  visitedPaths,
} from './check.js';

const ROOT = path.resolve(import.meta.dirname, '../../../../..');

const tree = `
export interface FileRouteTypes {
  fileRoutesByFullPath: FileRoutesByFullPath
  fullPaths:
    | '/'
    | '/courses/'
    | '/learn/$courseId/lesson/$lessonId'
  fileRoutesByTo: FileRoutesByTo
  to:
    | '/'
}`;

const scenario = `
  await page.goto(PORTALS.student);
  await page.goto(\`\${PORTALS.student}/courses\`);
  await page.goto(
    \`\${PORTALS.student}/learn/\${courseId}/lesson/\${lessonId}?x=1\`,
  );
  await page.goto(\`\${PORTALS.instructor}\${path}\`);
  await page.goto(coursePageUrl(courseId));
`;

describe('routesOf', () => {
  it('reads the full paths, an index route without its trailing slash', () => {
    expect(routesOf(tree)).toEqual([
      '/',
      '/courses',
      '/learn/$courseId/lesson/$lessonId',
    ]);
  });
});

describe('routesOf without a list', () => {
  it('refuses a file it cannot read, rather than finding no routes', () => {
    expect(() => routesOf('export {}')).toThrow('fullPaths');
  });
});

describe('visitedPaths', () => {
  it('reads the portal and path of each goto it can name', () => {
    expect(visitedPaths(scenario)).toEqual([
      { portal: 'student', path: '/' },
      { portal: 'student', path: '/courses' },
      { portal: 'student', path: '/learn/*/lesson/*' },
    ]);
  });

  it('reads a goto whose call is never closed, and skips unknown portals and paths that are not paths', () => {
    expect(
      visitedPaths(
        'page.goto(`${PORTALS.admin}/payments`, { x: 1 \n page.goto(`${PORTALS.nope}/x`);\n page.goto(`${PORTALS.admin}payments`);',
      ),
    ).toEqual([{ portal: 'admin', path: '/payments' }]);
  });
});

describe('findMissing', () => {
  const routes = {
    admin: ['/', '/payments'],
    instructor: [],
    student: routesOf(tree),
  };

  it('names a route no goto opens', () => {
    expect(findMissing(routes, scenario, [])).toEqual([
      { portal: 'admin', route: '/' },
      { portal: 'admin', route: '/payments' },
    ]);
  });

  it('skips an allow-listed route', () => {
    expect(
      findMissing(routes, scenario, [
        { portal: 'admin', route: '/', reason: 'redirect only' },
        { portal: 'admin', route: '/payments', reason: 'a reason' },
      ]),
    ).toEqual([]);
  });

  it('says which route and what to add', () => {
    const message = failureMessage(
      [{ portal: 'admin', route: '/payments' }],
      [],
    );
    expect(message).toContain("admin portal's /payments");
    expect(message).toContain('page.goto');
    expect(message).toContain('ALLOW_LIST');
  });

  it('says which allow-list entry to remove', () => {
    expect(failureMessage([], ['student /gone is not a route any more'])).toBe(
      'ALLOW_LIST in packages/tooling/agent/src/phone-width-coverage/check.ts: student /gone is not a route any more. Remove its entry.',
    );
  });
});

describe('findStale', () => {
  it('flags an allow-list entry for a route that has a step or is gone', () => {
    const routes = { admin: [], instructor: [], student: routesOf(tree) };
    expect(
      findStale(routes, scenario, [
        { portal: 'student', route: '/courses', reason: 'x' },
        { portal: 'student', route: '/gone', reason: 'x' },
      ]),
    ).toHaveLength(2);
  });
});

describe('the portals today', () => {
  const routes = Object.fromEntries(
    PORTALS.map((portal) => [
      portal,
      routesOf(readFileSync(path.join(ROOT, routeTreePath(portal)), 'utf8')),
    ]),
  ) as Record<Portal, string[]>;
  const source = SCENARIO_PATHS.map((file) =>
    readFileSync(path.join(ROOT, file), 'utf8'),
  ).join('\n');

  it('has a phone-width step or a reason for every route', () => {
    expect(findMissing(routes, source)).toEqual([]);
  });

  it('has no allow-list entry that is out of date', () => {
    expect(findStale(routes, source)).toEqual([]);
  });

  it('gives every allow-list entry a reason', () => {
    for (const entry of ALLOW_LIST) {
      expect(entry.reason.length).toBeGreaterThan(10);
    }
  });
});
