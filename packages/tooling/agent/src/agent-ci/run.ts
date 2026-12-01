/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AGENT_BRANCH,
  type CiPlan,
  EXHAUSTED_LABEL,
  planCi,
  REVIEW_STATUS_CONTEXT,
} from './plan.js';

// Run by .github/workflows/agent-ci.yml when the PR Checks workflow finishes,
// or when Codecov finishes a check run: Codecov reports coverage as a check
// run of its own after PR Checks has already passed, so a coverage failure
// never fails the workflow run.
// DRY_RUN=true prints what it would do and changes nothing.

export interface Deps {
  env: Record<string, string | undefined>;
  /** Runs the GitHub CLI with these arguments and returns its output. */
  gh: (args: string[]) => string;
  log: (message: string) => void;
}

interface WorkflowRun {
  id: number;
  event: string;
  conclusion: string | null;
  head_branch: string;
  head_sha: string;
  html_url: string;
  pull_requests?: { number: number }[];
}

interface CheckRun {
  name: string;
  conclusion: string | null;
  head_sha: string;
  html_url: string;
  details_url?: string | null;
  output?: { title?: string | null };
  check_suite: { head_branch: string | null };
  pull_requests?: { number: number }[];
}

// What either event says about the failure, in one shape.
interface Trigger {
  event: string;
  conclusion: string | null;
  headBranch: string;
  headSha: string;
  url: string;
  pullRequest: number | undefined;
  failedChecks: () => string[];
}

const isFailure = (conclusion: string | null) =>
  conclusion === 'failure' || conclusion === 'timed_out';

const fromWorkflowRun = (
  repository: string,
  gh: Deps['gh'],
  workflowRun: WorkflowRun,
): Trigger => ({
  event: workflowRun.event,
  conclusion: workflowRun.conclusion,
  headBranch: workflowRun.head_branch,
  headSha: workflowRun.head_sha,
  url: workflowRun.html_url,
  pullRequest: workflowRun.pull_requests?.[0]?.number,
  failedChecks: () =>
    gh([
      'api',
      `repos/${repository}/actions/runs/${workflowRun.id}/jobs?per_page=100`,
      '--jq',
      '.jobs[] | select(.conclusion == "failure" or .conclusion == "timed_out") | .name',
    ])
      .split('\n')
      .filter(Boolean),
});

const fromCheckRun = (checkRun: CheckRun): Trigger => ({
  // A check run carries no triggering event. It is answered only through the
  // open pull request whose head is the check run's commit, so it is treated
  // as a pull request run.
  event: 'pull_request',
  conclusion: checkRun.conclusion,
  headBranch: checkRun.check_suite.head_branch ?? '',
  headSha: checkRun.head_sha,
  // Codecov's report, which names the uncovered lines, not the bare check.
  url: checkRun.details_url || checkRun.html_url,
  pullRequest: checkRun.pull_requests?.[0]?.number,
  // The title is Codecov's summary, e.g. "60.00% of diff hit (target 80.00%)".
  failedChecks: () => [
    checkRun.output?.title
      ? `${checkRun.name} (${checkRun.output.title})`
      : checkRun.name,
  ],
});

const bodyFile = (body: string): string => {
  const file = join(mkdtempSync(join(tmpdir(), 'agent-ci-')), 'body.md');
  writeFileSync(file, body);
  return file;
};

// Posts what `planCi` decided: the give-up comment, or the attempt label and
// the failed review status that sends the agent back. Shared with
// agent-conflicts.
export const applyCiPlan = (
  gh: Deps['gh'],
  notice: (message: string) => void,
  {
    repository,
    number,
    headSha,
    url,
    plan,
  }: {
    repository: string;
    number: number;
    headSha: string;
    url: string;
    plan: Exclude<CiPlan, { action: 'ignore' }>;
  },
): void => {
  if (plan.action === 'give-up') {
    gh([
      'api',
      '-X',
      'POST',
      `repos/${repository}/issues/${number}/labels`,
      '-f',
      `labels[]=${EXHAUSTED_LABEL}`,
    ]);
    gh([
      'api',
      '-X',
      'POST',
      `repos/${repository}/issues/${number}/comments`,
      '-F',
      `body=@${bodyFile(plan.comment)}`,
    ]);
    notice(`Gave up on #${number} after the attempt limit`);
    return;
  }
  // The label first: if the status then fails to post, the next failed run
  // counts one more attempt instead of repeating this one for ever.
  gh([
    'api',
    '-X',
    'POST',
    `repos/${repository}/issues/${number}/labels`,
    '-f',
    `labels[]=${plan.label}`,
  ]);
  gh([
    'api',
    '-X',
    'POST',
    `repos/${repository}/statuses/${headSha}`,
    '-f',
    'state=failure',
    '-f',
    `context=${REVIEW_STATUS_CONTEXT}`,
    '-f',
    `description=${plan.description}`,
    '-f',
    `target_url=${url}`,
  ]);
  notice(
    `Sent #${number} back to the agent (fix attempt ${plan.attempt}): ${plan.description}`,
  );
};

export const run = ({ env, gh, log }: Deps): void => {
  const repository = env.GITHUB_REPOSITORY;
  if (!repository || !env.GITHUB_EVENT_PATH) {
    throw new Error('GITHUB_REPOSITORY and GITHUB_EVENT_PATH must be set');
  }
  const dryRun = env.DRY_RUN === 'true';
  const notice = (message: string) => log(`::notice::${message}`);
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')) as {
    workflow_run?: WorkflowRun;
    check_run?: CheckRun;
  };
  let trigger: Trigger;
  if (event.workflow_run) {
    trigger = fromWorkflowRun(repository, gh, event.workflow_run);
  } else if (event.check_run) {
    trigger = fromCheckRun(event.check_run);
  } else {
    throw new Error('Expected a workflow_run or check_run event');
  }

  // Checked before anything is looked up, and before the branch name is used
  // in a request: it comes from the pull request's author.
  if (!AGENT_BRANCH.test(trigger.headBranch)) {
    notice('Nothing to do: not an agent branch');
    return;
  }

  let number = trigger.pullRequest;
  if (number === undefined) {
    const owner = repository.split('/')[0];
    const found = gh([
      'api',
      `repos/${repository}/pulls?state=open&head=${owner}:${trigger.headBranch}`,
      '--jq',
      '.[0].number // empty',
    ]).trim();
    number = found ? Number(found) : undefined;
  }
  if (number === undefined) {
    notice('Nothing to do: no open pull request for this branch');
    return;
  }

  const pr = JSON.parse(gh(['api', `repos/${repository}/pulls/${number}`])) as {
    state: string;
    head: { sha: string };
    labels: { name: string }[];
  };
  const statuses = JSON.parse(
    gh(['api', `repos/${repository}/commits/${trigger.headSha}/statuses`]),
  ) as { context: string; state: string }[];
  const failedJobs = isFailure(trigger.conclusion)
    ? trigger.failedChecks()
    : [];

  const plan = planCi(
    {
      event: trigger.event,
      conclusion: trigger.conclusion,
      headBranch: trigger.headBranch,
      headSha: trigger.headSha,
    },
    {
      open: pr.state === 'open',
      headSha: pr.head.sha,
      labels: pr.labels.map((label) => label.name),
      // The newest status for the context comes first.
      reviewStatus: statuses.find(
        (status) => status.context === REVIEW_STATUS_CONTEXT,
      )?.state,
    },
    failedJobs,
  );

  if (plan.action === 'ignore') {
    notice(`Nothing to do for #${number}: ${plan.reason}`);
    return;
  }
  if (dryRun) {
    log(JSON.stringify({ pullRequest: number, plan }, null, 2));
    return;
  }
  applyCiPlan(gh, notice, {
    repository,
    number,
    headSha: trigger.headSha,
    url: trigger.url,
    plan,
  });
};
