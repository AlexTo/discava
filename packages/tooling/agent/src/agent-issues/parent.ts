/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import type { Phase } from './tasks.js';

// A feature's parent issue (the `**Parent issue**` line of spec.md). The
// agent's pull requests only say `Refs #<parent>`, so nothing else closes it:
// each implementation issue is linked to it as a sub-issue, and once the agent
// has no tasks left the workflow closes it, or says on it which (human) tasks
// are still open.

type Gh = (args: string[]) => string;

const WORKFLOW_AUTHOR = 'github-actions[bot]';

/** Marks the comment that lists the open (human) tasks, so it is said once. */
export const doneMarker = (folder: string): string =>
  `<!-- agent-issue done:${folder} -->`;

/** The (human) tasks not yet ticked, in file order. */
export const openHumanTasks = (phases: Phase[]): string[] =>
  phases
    .flatMap((phase) => phase.tasks)
    .filter((task) => task.human && !task.done)
    .map((task) => task.id);

export const doneComment = (folder: string, humanTasks: string[]): string =>
  humanTasks.length === 0
    ? [
        `Every task in \`specs/${folder}/tasks.md\` is ticked and merged, so this issue is done.`,
        '',
      ].join('\n')
    : [
        doneMarker(folder),
        `The agent's work for \`specs/${folder}/\` is merged. These **(human)** tasks in its \`tasks.md\` are not ticked yet: ${humanTasks.join(', ')}.`,
        '',
        'Tick them once they are done, then run the **Agent Issues** workflow by hand with this spec folder to close this issue.',
        '',
      ].join('\n');

/** Links an implementation issue to its parent as a sub-issue. */
export const linkSubIssue = ({
  repository,
  parent,
  issue,
  gh,
}: {
  repository: string;
  parent: number;
  issue: string;
  gh: Gh;
}): void => {
  // The endpoint takes the issue's id, not its number.
  const id = gh([
    'api',
    `repos/${repository}/issues/${issue}`,
    '--jq',
    '.id',
  ]).trim();
  gh([
    'api',
    '-X',
    'POST',
    `repos/${repository}/issues/${parent}/sub_issues`,
    '-F',
    `sub_issue_id=${id}`,
  ]);
};

/**
 * Closes the parent once no task is left, or comments the open (human)
 * tasks on it, once. Returns what it did, for the run's notices.
 */
export const finishParent = ({
  repository,
  folder,
  parent,
  humanTasks,
  gh,
  bodyFile,
}: {
  repository: string;
  folder: string;
  parent: number;
  humanTasks: string[];
  gh: Gh;
  bodyFile: (body: string) => string;
}): string => {
  const { state, isPullRequest } = JSON.parse(
    gh([
      'api',
      `repos/${repository}/issues/${parent}`,
      '--jq',
      '{state, isPullRequest: (.pull_request != null)}',
    ]),
  ) as { state: string; isPullRequest: boolean };
  if (isPullRequest) {
    return `parent #${parent} is a pull request, not an issue; left alone`;
  }
  if (state !== 'open') {
    return `parent #${parent} is already closed`;
  }
  const body = doneComment(folder, humanTasks);
  if (humanTasks.length === 0) {
    gh([
      'issue',
      'close',
      String(parent),
      '--reason',
      'completed',
      '--comment',
      body,
    ]);
    return `closed parent #${parent}`;
  }
  // Only the workflow's own comment counts: anyone can write the marker.
  const said = gh([
    'api',
    `repos/${repository}/issues/${parent}/comments`,
    '--paginate',
    '--jq',
    `.[] | select(.user.login == "${WORKFLOW_AUTHOR}") | .body`,
  ]).includes(doneMarker(folder));
  if (said) {
    return `parent #${parent} already lists the open (human) tasks`;
  }
  gh(['issue', 'comment', String(parent), '--body-file', bodyFile(body)]);
  return `listed the open (human) tasks on parent #${parent}`;
};
