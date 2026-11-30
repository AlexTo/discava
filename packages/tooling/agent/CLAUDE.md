# CLAUDE.md: packages/tooling/agent

Loaded when working in `packages/tooling/agent`. The repo-wide rules are in the root [CLAUDE.md](../../../CLAUDE.md).

The tooling the agent and PR workflows in `.github/workflows/` run. Each is invoked by an Nx target; `project.json` lists them. The rules of each check are in its folder under `src/`:

- `agent-issues`: `agent-issue` (picks the next issue), `validate-tasks`, `archive-specs`. `agent-issue` also links each issue it opens to the spec's parent issue as a sub-issue, and once no task is left for the agent closes the parent, or lists its unticked (human) tasks on it once (`parent.ts`); running Agent Issues by hand after ticking them closes it
- `agent-ci`: `agent-ci-status`
- `agent-conflicts`: `agent-conflict-status` (sends an agent pull request that conflicts with `main` back to the agent, out of `agent-ci`'s attempts; GitHub runs no PR Checks on a pull request it can't merge)
- `agent-review`: `agent-review-status`
- `helpers/conversation-lock.ts` locks the issues the Agent Issues and Post-merge Verify workflows open
- `post-merge-test`: `post-merge-test` (opens an `openhands-test` issue to test each pull request Deploy put on discava-development; the issue says only what to test, and how to test is the agent's own prompt in OpenHands)
- `pr-scope`: `pr-scope` (fails a pull request carrying another open pull request's commits or committed build output, or an issue branch whose description doesn't name its issue or closes another)
- `ui-screenshots`: `ui-screenshots`, `screenshots-comment`
- `invariant-coverage`: `entity-writers` and `invariant-coverage` (see `packages/databases/core-table/CLAUDE.md`); `WRITER_PACKAGES` in `src/invariant-coverage/scan.ts` lists the packages it scans

The workflows name these targets, so renaming one means editing `.github/workflows/`, which the agent may not do.
