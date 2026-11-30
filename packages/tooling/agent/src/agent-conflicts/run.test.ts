/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MERGEABLE_POLLS, run } from './run.js';

const SHA = '0123456789abcdef0123456789abcdef01234567';
const REPOSITORY = 'AlexTo/discava';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'agent-conflicts-test-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

interface FakePull {
  number: number;
  ref?: string;
  repo?: string;
  /** What each successive read of the pull request answers. */
  mergeable: (boolean | null)[];
  labels?: string[];
}

interface Scenario {
  ref: string;
  pulls: FakePull[];
  statuses?: { context: string; state: string }[];
  dryRun?: boolean;
}

const runScenario = (scenario: Scenario) => {
  const eventPath = join(dir, 'event.json');
  writeFileSync(
    eventPath,
    JSON.stringify({
      ref: scenario.ref,
      repository: { default_branch: 'main' },
    }),
  );
  const reads = new Map<number, number>();
  const calls: string[][] = [];
  const written: { path: string; fields: string }[] = [];
  const logs: string[] = [];
  let sleeps = 0;
  const summary = (pull: FakePull) => ({
    number: pull.number,
    head: {
      ref: pull.ref ?? `openhands/issue-${pull.number}`,
      repo: { full_name: pull.repo ?? REPOSITORY },
      sha: SHA,
    },
  });
  run({
    env: {
      GITHUB_REPOSITORY: REPOSITORY,
      GITHUB_EVENT_PATH: eventPath,
      ...(scenario.dryRun && { DRY_RUN: 'true' }),
    },
    log: (message) => logs.push(message),
    sleep: () => {
      sleeps++;
    },
    gh: (args) => {
      calls.push(args);
      const path = args.find((arg) => arg.startsWith('repos/')) ?? '';
      if (args.includes('POST')) {
        written.push({
          path,
          fields: args
            .filter((_, index) => args[index - 1] === '-f')
            .join(' | '),
        });
        return '';
      }
      if (path.includes('/pulls?state=open&per_page')) {
        return JSON.stringify([scenario.pulls.map(summary)]);
      }
      if (path.includes('/pulls?state=open&head=')) {
        const branch = path.split(':')[1];
        const found = scenario.pulls.find(
          (pull) => summary(pull).head.ref === branch,
        );
        return found ? `${found.number}\n` : '';
      }
      const pullMatch = /\/pulls\/(\d+)$/.exec(path);
      if (pullMatch) {
        const number = Number(pullMatch[1]);
        const pull = scenario.pulls.find((p) => p.number === number);
        if (!pull) throw new Error(`No pull ${number}`);
        const read = reads.get(number) ?? 0;
        reads.set(number, read + 1);
        return JSON.stringify({
          ...summary(pull),
          state: 'open',
          mergeable: pull.mergeable[Math.min(read, pull.mergeable.length - 1)],
          labels: (pull.labels ?? []).map((name) => ({ name })),
        });
      }
      if (path.endsWith('/statuses')) {
        return JSON.stringify(scenario.statuses ?? []);
      }
      throw new Error(`Unexpected gh call: ${args.join(' ')}`);
    },
  });
  return { calls, written, logs, sleeps: () => sleeps };
};

describe('a push to main', () => {
  it('sends back each agent pull request that now conflicts', () => {
    const { written } = runScenario({
      ref: 'refs/heads/main',
      pulls: [
        { number: 1, mergeable: [false] },
        { number: 2, mergeable: [true] },
        { number: 3, mergeable: [false], ref: 'feature/x' },
        { number: 4, mergeable: [false], repo: 'someone/fork' },
      ],
    });
    expect(written).toEqual([
      {
        path: `repos/${REPOSITORY}/issues/1/labels`,
        fields: 'labels[]=ci-fix-1',
      },
      {
        path: `repos/${REPOSITORY}/statuses/${SHA}`,
        fields: [
          'state=failure',
          'context=software-factory/review',
          'description=Conflicts with main (fix attempt 1 of 5): merge main into the branch, resolve the conflicts and push',
          `target_url=https://github.com/${REPOSITORY}/pull/1`,
        ].join(' | '),
      },
    ]);
  });

  it('waits while GitHub works mergeability out, then answers', () => {
    const { written, sleeps } = runScenario({
      ref: 'refs/heads/main',
      pulls: [{ number: 1, mergeable: [null, null, false] }],
    });
    expect(sleeps()).toBe(2);
    expect(written).toHaveLength(2);
  });

  it('gives up waiting and sends nothing back when it never finds out', () => {
    const { written, sleeps } = runScenario({
      ref: 'refs/heads/main',
      pulls: [{ number: 1, mergeable: [null] }],
    });
    expect(sleeps()).toBe(MERGEABLE_POLLS - 1);
    expect(written).toEqual([]);
  });

  it('does not send a commit back that was already sent back', () => {
    const { written } = runScenario({
      ref: 'refs/heads/main',
      pulls: [{ number: 1, mergeable: [false] }],
      statuses: [{ context: 'software-factory/review', state: 'failure' }],
    });
    expect(written).toEqual([]);
  });

  it('counts the attempts already on the pull request', () => {
    const { written } = runScenario({
      ref: 'refs/heads/main',
      pulls: [{ number: 1, mergeable: [false], labels: ['ci-fix-2'] }],
    });
    expect(written[0].fields).toBe('labels[]=ci-fix-3');
  });

  it('does nothing when there is no open agent pull request', () => {
    const { written, logs } = runScenario({
      ref: 'refs/heads/main',
      pulls: [{ number: 1, mergeable: [false], ref: 'feature/x' }],
    });
    expect(written).toEqual([]);
    expect(logs.join('\n')).toContain('no open agent pull request');
  });

  it('writes nothing on a dry run', () => {
    const { written, logs } = runScenario({
      ref: 'refs/heads/main',
      pulls: [{ number: 1, mergeable: [false] }],
      dryRun: true,
    });
    expect(written).toEqual([]);
    expect(logs.join('\n')).toContain('"action": "send-back"');
  });
});

describe('a push to an agent branch', () => {
  it('checks only that branch’s pull request', () => {
    const { written } = runScenario({
      ref: 'refs/heads/openhands/issue-2',
      pulls: [
        { number: 1, mergeable: [false] },
        { number: 2, mergeable: [false] },
      ],
    });
    expect(written[0].path).toBe(`repos/${REPOSITORY}/issues/2/labels`);
    expect(written).toHaveLength(2);
  });

  it('looks nothing up for a branch that is not an agent branch', () => {
    const { calls } = runScenario({
      ref: 'refs/heads/feature/x',
      pulls: [{ number: 1, mergeable: [false] }],
    });
    expect(calls).toEqual([]);
  });
});

describe('the environment', () => {
  it('must name the repository and the event', () => {
    expect(() =>
      run({ env: {}, gh: () => '', log: () => {}, sleep: () => {} }),
    ).toThrow('GITHUB_REPOSITORY and GITHUB_EVENT_PATH must be set');
  });
});
