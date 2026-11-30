/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import {
  type ChangedFile,
  type Commit,
  checkPrScope,
  type OtherPull,
} from './check.js';

// The entry point `nx run @discava/tooling-agent:pr-scope` runs, for the
// `PR scope` job in .github/workflows/pr-scope.yml. It reads the pull
// request's description, commits, files and labels from the API at the time
// it runs, so an edited description or a waiver label counts once the job
// runs again.
const repository = process.env.GITHUB_REPOSITORY;
const eventPath = process.env.GITHUB_EVENT_PATH;
if (!repository || !eventPath) {
  throw new Error('GITHUB_REPOSITORY and GITHUB_EVENT_PATH must be set');
}
const event = JSON.parse(readFileSync(eventPath, 'utf8')) as {
  pull_request: { number: number };
};
const { number } = event.pull_request;

const gh = (args: string[]) =>
  execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
// --slurp joins the pages into one array of arrays.
const all = <T>(path: string): T[] =>
  (JSON.parse(gh(['api', '--paginate', '--slurp', path])) as T[][]).flat();

interface ApiCommit {
  sha: string;
  parents: unknown[];
}

const pull = JSON.parse(gh(['api', `repos/${repository}/pulls/${number}`])) as {
  body: string | null;
  head: { ref: string };
  labels: { name: string }[];
};
const commits: Commit[] = all<ApiCommit>(
  `repos/${repository}/pulls/${number}/commits?per_page=100`,
).map((commit) => ({ sha: commit.sha, parents: commit.parents.length }));
const files = all<ChangedFile>(
  `repos/${repository}/pulls/${number}/files?per_page=100`,
);

const others: OtherPull[] = all<{
  number: number;
  head: { repo: { full_name: string } | null };
}>(`repos/${repository}/pulls?state=open&per_page=100`)
  .filter(
    (other) =>
      other.number !== number && other.head.repo?.full_name === repository,
  )
  .map((other) => ({
    number: other.number,
    commits: all<ApiCommit>(
      `repos/${repository}/pulls/${other.number}/commits?per_page=100`,
    )
      .filter((commit) => commit.parents.length < 2)
      .map((commit) => commit.sha),
  }));

const problems = checkPrScope(
  {
    headBranch: pull.head.ref,
    body: pull.body ?? '',
    commits,
    files,
    labels: pull.labels.map((label) => label.name),
  },
  others,
);
if (problems.length === 0) {
  console.log('OK: the pull request holds only its own change');
} else {
  for (const problem of problems) console.log(`::error::${problem}`);
  process.exit(1);
}
