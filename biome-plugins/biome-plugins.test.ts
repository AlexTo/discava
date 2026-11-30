/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = import.meta.dirname;

// What each plugin says, so a fixture proves the right rule fired.
const rules = {
  'pending-button': 'A button whose action is running is a `PendingButton`',
  'conditional-live-region':
    '`StatusMessage` is mounted before it has anything to say',
  'counter-live-region': 'A character counter or a clock is not a live region',
  'error-message': 'Use `apiErrorMessage(error)`',
  'hash-anchor': 'Use a router `Link` with `hash`',
  'setter-in-catch': 'A failed save keeps everything that was typed',
  'opensearch-retries': 'also sets `maxRetries: 0`',
} as const;

const lint = (fixture: string) => {
  const result = spawnSync(
    'pnpm',
    [
      'exec',
      'biome',
      'lint',
      `--config-path=${join(dir, 'test.biome.json')}`,
      join(dir, '__fixtures__', fixture),
    ],
    { cwd: join(dir, '..'), encoding: 'utf8' },
  );
  return `${result.stdout}${result.stderr}`;
};

describe.each(Object.entries(rules))('%s', (rule, message) => {
  it('passes the passing snippet', () => {
    expect(lint(`${rule}.pass.tsx`)).not.toContain(message);
  });

  it('flags the failing snippet', () => {
    const output = lint(`${rule}.fail.tsx`);
    expect(output).toContain(message);
    for (const [other, otherMessage] of Object.entries(rules)) {
      if (other !== rule) expect(output).not.toContain(otherMessage);
    }
  });
});
