/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { readFileSync } from 'node:fs';
import { AGENT_BRANCH, REVIEW_STATUS_CONTEXT } from '../agent-ci/plan.js';
import { applyCiPlan, type Deps as CiDeps } from '../agent-ci/run.js';
import { type ConflictState, planConflict } from './plan.js';

// Run by .github/workflows/agent-conflicts.yml on a push to `main`, which can
// leave any open agent pull request conflicting, and on a push to an agent
// branch, which may still conflict. Sends each conflicting agent pull request
// back to the agent through agent-ci's review status.
// DRY_RUN=true prints what it would do and changes nothing.

export interface Deps extends CiDeps {
  /** Waits, so GitHub can work out whether a pull request still merges. */
  sleep: (ms: number) => void;
}

// GitHub works mergeability out in the background after a push, and answers
// `mergeable: null` until it has. A minute covers it in practice.
export const MERGEABLE_POLLS = 6;
export const MERGEABLE_POLL_MS = 10_000;

interface PullSummary {
  number: number;
  head: { ref: string; repo: { full_name: string } | null };
}

interface Pull extends PullSummary {
  state: string;
  mergeable: boolean | null;
  head: PullSummary['head'] & { sha: string };
  labels: { name: string }[];
}

export const run = ({ env, gh, log, sleep }: Deps): void => {
  const repository = env.GITHUB_REPOSITORY;
  if (!repository || !env.GITHUB_EVENT_PATH) {
    throw new Error('GITHUB_REPOSITORY and GITHUB_EVENT_PATH must be set');
  }
  const dryRun = env.DRY_RUN === 'true';
  const notice = (message: string) => log(`::notice::${message}`);
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')) as {
    ref: string;
    repository: { default_branch: string };
  };
  const branch = event.ref.replace(/^refs\/heads\//, '');

  const isOwnAgentPull = (pull: PullSummary) =>
    AGENT_BRANCH.test(pull.head.ref) &&
    pull.head.repo?.full_name === repository;

  let numbers: number[];
  if (branch === event.repository.default_branch) {
    // --slurp joins the pages into one array of arrays.
    const pages = JSON.parse(
      gh([
        'api',
        '--paginate',
        '--slurp',
        `repos/${repository}/pulls?state=open&per_page=100`,
      ]),
    ) as PullSummary[][];
    numbers = pages
      .flat()
      .filter(isOwnAgentPull)
      .map((pull) => pull.number);
  } else {
    // Checked before the branch name is used in a request: it comes from
    // whoever pushed.
    if (!AGENT_BRANCH.test(branch)) {
      notice('Nothing to do: not an agent branch');
      return;
    }
    const owner = repository.split('/')[0];
    const found = gh([
      'api',
      `repos/${repository}/pulls?state=open&head=${owner}:${branch}`,
      '--jq',
      '.[0].number // empty',
    ]).trim();
    numbers = found ? [Number(found)] : [];
  }
  if (numbers.length === 0) {
    notice('Nothing to do: no open agent pull request');
    return;
  }

  const fetchPull = (number: number) =>
    JSON.parse(gh(['api', `repos/${repository}/pulls/${number}`])) as Pull;
  // Asking for a pull request is what starts GitHub working its mergeability
  // out, so every one is asked for before the first wait.
  let pulls = numbers.map(fetchPull);
  for (
    let poll = 1;
    poll < MERGEABLE_POLLS && pulls.some((pull) => pull.mergeable === null);
    poll++
  ) {
    sleep(MERGEABLE_POLL_MS);
    pulls = pulls.map((pull) =>
      pull.mergeable === null ? fetchPull(pull.number) : pull,
    );
  }

  for (const pull of pulls) {
    const statuses = JSON.parse(
      gh(['api', `repos/${repository}/commits/${pull.head.sha}/statuses`]),
    ) as { context: string; state: string }[];
    const state: ConflictState = {
      number: pull.number,
      open: pull.state === 'open',
      headBranch: pull.head.ref,
      headSha: pull.head.sha,
      mergeable: pull.mergeable,
      labels: pull.labels.map((label) => label.name),
      // The newest status for the context comes first.
      reviewStatus: statuses.find(
        (status) => status.context === REVIEW_STATUS_CONTEXT,
      )?.state,
    };
    const plan = planConflict(state);
    if (plan.action === 'ignore') {
      notice(`Nothing to do for #${pull.number}: ${plan.reason}`);
      continue;
    }
    if (dryRun) {
      log(JSON.stringify({ pullRequest: pull.number, plan }, null, 2));
      continue;
    }
    applyCiPlan(gh, notice, {
      repository,
      number: pull.number,
      headSha: pull.head.sha,
      url: `https://github.com/${repository}/pull/${pull.number}`,
      plan,
    });
  }
};
