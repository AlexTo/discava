/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { type CiPlan, planCi } from '../agent-ci/plan.js';

// What to do about an agent's pull request that conflicts with `main`.
// GitHub runs no `pull_request` workflow for a pull request it can't merge,
// so PR Checks never fails and agent-ci never sends the agent back: the
// reviewer was the first to notice, and spent a whole review saying "rebase"
// (#545 three times, #554, #577, #578, #667, #1206). This sends the agent
// back as a failed run would, out of the same attempts.

export const CONFLICT_HEADLINE = 'Conflicts with main';
export const CONFLICT_DETAIL =
  'merge main into the branch, resolve the conflicts and push';

export interface ConflictState {
  number: number;
  open: boolean;
  headBranch: string;
  headSha: string;
  /** GitHub's `mergeable`: null while it is still working it out. */
  mergeable: boolean | null;
  labels: string[];
  /** The state of the review status on `headSha`, if it has one. */
  reviewStatus: string | undefined;
}

export const planConflict = (pr: ConflictState): CiPlan => {
  if (pr.mergeable === null) {
    return {
      action: 'ignore',
      reason: 'GitHub has not worked out mergeability',
    };
  }
  if (pr.mergeable) {
    return { action: 'ignore', reason: 'no conflict with main' };
  }
  return planCi(
    {
      event: 'pull_request',
      conclusion: 'failure',
      headBranch: pr.headBranch,
      headSha: pr.headSha,
    },
    {
      open: pr.open,
      headSha: pr.headSha,
      labels: pr.labels,
      reviewStatus: pr.reviewStatus,
    },
    [CONFLICT_DETAIL],
    CONFLICT_HEADLINE,
  );
};
