/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  checkPrScope,
  closedIssues,
  type PullRequest,
  STACKED_LABEL,
} from './check.js';

const pr = (overrides: Partial<PullRequest> = {}): PullRequest => ({
  headBranch: 'openhands/issue-1164',
  body: 'Shows an error with Try again.\n\nCloses #1164',
  commits: [
    { sha: 'aaaaaaaa1111', parents: 1 },
    { sha: 'bbbbbbbb2222', parents: 2 },
  ],
  files: [{ filename: 'packages/a/src/x.ts', status: 'modified' }],
  labels: [],
  ...overrides,
});

describe('checkPrScope', () => {
  it('passes a pull request that holds only its own change', () => {
    expect(checkPrScope(pr(), [{ number: 9, commits: ['cccc'] }])).toEqual([]);
  });

  it('flags a commit that another open pull request also has', () => {
    // #1189, which carries #1188's commit as well as its own.
    const problems = checkPrScope(
      pr({
        commits: [
          { sha: 'aaaaaaaa1111', parents: 1 },
          { sha: 'ffffffff3333', parents: 1 },
        ],
      }),
      [{ number: 1188, commits: ['aaaaaaaa1111', 'dddd'] }],
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(
      'aaaaaaaa is also in open pull request #1188',
    );
  });

  it('passes the pull request whose commits another one carries', () => {
    // #1188 itself, while #1189, branched from it, is open.
    expect(
      checkPrScope(pr(), [{ number: 1189, commits: ['aaaaaaaa1111', 'eeee'] }]),
    ).toEqual([]);
  });

  it('flags a pull request with the same commits as another', () => {
    expect(
      checkPrScope(pr(), [{ number: 1190, commits: ['aaaaaaaa1111'] }]),
    ).toEqual([expect.stringContaining('also in open pull request #1190')]);
  });

  it('ignores a shared merge commit, and anything with the waiver label', () => {
    expect(
      checkPrScope(pr(), [{ number: 1188, commits: ['bbbbbbbb2222'] }]),
    ).toEqual([]);
    expect(
      checkPrScope(pr({ labels: [STACKED_LABEL] }), [
        { number: 1188, commits: ['aaaaaaaa1111'] },
      ]),
    ).toEqual([]);
  });

  it('flags committed build output, but not its removal', () => {
    const problems = checkPrScope(
      pr({
        files: [
          { filename: 'packages/a/tsconfig.tsbuildinfo', status: 'added' },
          {
            filename: 'packages/b/tsconfig.lib.tsbuildinfo',
            status: 'removed',
          },
        ],
      }),
      [],
    );
    expect(problems).toEqual([
      expect.stringContaining('packages/a/tsconfig.tsbuildinfo.'),
    ]);
  });

  it("flags an issue branch whose description doesn't name its issue", () => {
    const problems = checkPrScope(
      pr({ body: 'Shows the caption language.\n\nCloses #11640' }),
      [],
    );
    expect(problems[0]).toContain("doesn't mention #1164");
  });

  it('flags an issue branch whose description closes another issue', () => {
    const problems = checkPrScope(
      pr({ body: 'Refs #1164\n\nFixes: #1157, and closes #1157' }),
      [],
    );
    expect(problems).toEqual([expect.stringContaining('closes #1157.')]);
  });

  it('accepts Refs for a partial fix, and skips other branches', () => {
    expect(checkPrScope(pr({ body: 'Refs #1164' }), [])).toEqual([]);
    expect(
      checkPrScope(pr({ headBranch: 'ci/x', body: 'Closes #1' }), []),
    ).toEqual([]);
  });
});

describe('closedIssues', () => {
  it('reads every GitHub closing keyword', () => {
    expect(
      closedIssues(
        'close #1 closes #2 closed #3 fix #4 Fixes #5 fixed #6 resolve #7 Resolves: #8 resolved #9 refs #10 prefix #11',
      ),
    ).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
});
