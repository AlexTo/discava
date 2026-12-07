/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  failureMessage,
  findMissing,
  findStale,
  PORTALS,
  type Portal,
  routesOf,
  routeTreePath,
  SCENARIO_PATHS,
} from './check.js';

const WORKSPACE_ROOT = path.resolve(import.meta.dirname, '../../../../..');

// The entry point `nx run @discava/tooling-agent:phone-width-coverage` runs,
// for the `Phone-width coverage` job in .github/workflows/pr-checks.yml.
const read = (file: string) =>
  readFileSync(path.join(WORKSPACE_ROOT, file), 'utf8');

const routes = Object.fromEntries(
  PORTALS.map((portal) => [portal, routesOf(read(routeTreePath(portal)))]),
) as Record<Portal, string[]>;
const scenario = SCENARIO_PATHS.map(read).join('\n');

const missing = findMissing(routes, scenario);
const stale = findStale(routes, scenario);
if (missing.length === 0 && stale.length === 0) {
  console.log(
    `OK: every route of the ${PORTALS.length} portals has a phone-width step or a reason not to`,
  );
} else {
  const message = failureMessage(missing, stale);
  console.log(`::error::${message.replaceAll('\n', '%0A')}`);
  console.log(message);
  process.exit(1);
}
