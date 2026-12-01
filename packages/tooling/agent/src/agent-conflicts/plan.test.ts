/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { type ConflictState, planConflict } from './plan.js';

const SHA = '0123456789abcdef0123456789abcdef01234567';

const pr = (overrides: Partial<ConflictState> = {}): ConflictState => ({
  number: 312,
  open: true,
  headBranch: 'openhands/issue-308',
  headSha: SHA,
  mergeable: false,
  labels: [],
  reviewStatus: undefined,
  ...overrides,
});

describe('planConflict', () => {
  it('sends a conflicting agent pull request back, saying so', () => {
    expect(planConflict(pr())).toEqual({
      action: 'send-back',
      attempt: 1,
      label: 'ci-fix-1',
      description:
        'Conflicts with main (fix attempt 1 of 5): merge main into the branch, resolve the conflicts and push',
    });
  });

  it('uses the attempts a failed run uses', () => {
    expect(planConflict(pr({ labels: ['ci-fix-2'] }))).toMatchObject({
      attempt: 3,
      label: 'ci-fix-3',
    });
    const labels = ['ci-fix-1', 'ci-fix-2', 'ci-fix-3', 'ci-fix-4', 'ci-fix-5'];
    expect(planConflict(pr({ labels })).action).toBe('give-up');
  });

  it('leaves a pull request that merges, or whose mergeability is unknown', () => {
    expect(planConflict(pr({ mergeable: true })).action).toBe('ignore');
    expect(planConflict(pr({ mergeable: null })).action).toBe('ignore');
  });

  it('does not send the same commit back twice', () => {
    expect(planConflict(pr({ reviewStatus: 'failure' })).action).toBe('ignore');
  });

  it('leaves branches that are not the agent’s', () => {
    expect(planConflict(pr({ headBranch: 'feature/x' })).action).toBe('ignore');
  });
});
