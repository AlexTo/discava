/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

// Holds a pull request to its own change, before a review is spent on it.
// Each rule is one the reviewer kept sending agent pull requests back for:
// - a commit that is also in another open pull request (#1189 and #1195
//   carried #1188's fix, #1287 part of #1291), so a change would land
//   without its own review;
// - a generated file that .gitignore keeps out (#548's tsconfig.tsbuildinfo,
//   brought in by a merge);
// - on an issue branch (`openhands/issue-N`), a description that doesn't
//   name issue N, or closes another issue (#1187 and #1207 had another
//   issue's description, and #1207 would have closed it).
// A maintainer waives the first rule, for pull requests stacked on purpose,
// with a label.

export const STACKED_LABEL = 'stacked-pr';

export interface Commit {
  sha: string;
  /** More than one for a merge commit. */
  parents: number;
}

export interface OtherPull {
  number: number;
  /** Its commits other than merge commits. */
  commits: string[];
}

export interface ChangedFile {
  filename: string;
  status: string;
}

export interface PullRequest {
  headBranch: string;
  body: string;
  commits: Commit[];
  files: ChangedFile[];
  labels: string[];
}

// Generated files the build writes, which .gitignore already keeps out, so
// one in a pull request came in by force or through a merge.
const GENERATED = /(^|\/)[^/]*\.tsbuildinfo$/;

const ISSUE_BRANCH = /^openhands\/issue-(\d+)$/;

// GitHub's closing keywords, followed by a reference in this repository.
const CLOSING_REFERENCE =
  /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+#(\d+)\b/gi;

export const closedIssues = (body: string): number[] =>
  [...body.matchAll(CLOSING_REFERENCE)].map((match) => Number(match[1]));

export const sharedCommits = (
  pr: PullRequest,
  others: OtherPull[],
): { number: number; shas: string[] }[] => {
  // A merge commit brings `main` in, and two branches can merge the same
  // `main` commit; only the commits that change something are compared.
  const own = new Set(
    pr.commits.filter((commit) => commit.parents < 2).map((c) => c.sha),
  );
  return (
    others
      .map((other) => ({
        number: other.number,
        shas: other.commits.filter((sha) => own.has(sha)),
        more: other.commits.some((sha) => !own.has(sha)),
      }))
      // Every commit of this pull request also in one with more: that one
      // was branched from this one and carries its commits, so that one is
      // flagged, not the pull request the commits belong to (#1188, carried
      // by #1189).
      .filter(
        (other) =>
          other.shas.length > 0 &&
          !(other.shas.length === own.size && other.more),
      )
      .map(({ number, shas }) => ({ number, shas }))
  );
};

export const checkPrScope = (
  pr: PullRequest,
  others: OtherPull[],
): string[] => {
  const problems: string[] = [];

  if (!pr.labels.includes(STACKED_LABEL)) {
    for (const { number, shas } of sharedCommits(pr, others)) {
      problems.push(
        `Commit${shas.length > 1 ? 's' : ''} ${shas.map((sha) => sha.slice(0, 8)).join(', ')} ${shas.length > 1 ? 'are' : 'is'} also in open pull request #${number}. Drop ${shas.length > 1 ? 'them' : 'it'} from this branch (start again from \`main\` and cherry-pick only this pull request's commits), so that change lands once, through its own review. If this pull request is stacked on #${number} on purpose, a maintainer can apply the \`${STACKED_LABEL}\` label.`,
      );
    }
  }

  const generated = pr.files
    .filter(
      (file) => file.status !== 'removed' && GENERATED.test(file.filename),
    )
    .map((file) => file.filename);
  if (generated.length > 0) {
    problems.push(
      `Generated build output is committed: ${generated.join(', ')}. .gitignore keeps it out; remove it with \`git rm --cached\`.`,
    );
  }

  const issue = ISSUE_BRANCH.exec(pr.headBranch)?.[1];
  if (issue) {
    if (!new RegExp(`#${issue}\\b`).test(pr.body)) {
      problems.push(
        `This branch is for issue #${issue}, but the description doesn't mention #${issue}. Describe this branch's change, with \`Closes #${issue}\` (or \`Refs #${issue}\` if it leaves part of the issue open).`,
      );
    }
    const others = [
      ...new Set(closedIssues(pr.body).filter((n) => n !== Number(issue))),
    ];
    if (others.length > 0) {
      problems.push(
        `This branch is for issue #${issue}, but the description closes ${others.map((n) => `#${n}`).join(', ')}. Check the description is for this branch's change, and use \`Refs\` for an issue this pull request doesn't finish.`,
      );
    }
  }

  return problems;
};
