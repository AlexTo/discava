# Discava Constitution

## Core Principles

### I. AWS-Native and Serverless Only
Discava targets one cloud provider (AWS) and one way to deploy (CDK). Features MUST NOT introduce a pluggable or multi-cloud backend, and MUST use managed, serverless AWS services.

Rationale: opinionated simplicity is the product. Every abstraction over the provider is code we maintain for no one.

### II. Generators First
New projects and components MUST be created with an `@aws/nx-plugin` generator (via the `nx-plugin-for-aws` MCP server) when one fits. Hand-scaffolding is allowed only when no generator applies, and the plan MUST say why.

Rationale: generator-owned structure stays upgradeable with the plugin.

### III. Everything Runs Locally
A feature MUST work under `pnpm dev` with Docker and no AWS account. Any AWS service a feature adds MUST get a local stand-in or a documented, justified exception. Backend code switches on `LOCAL_DEV=true`, with shared settings in `common-server-utils/local-dev`.

Rationale: contributors and CI exercise the real flows without a deployed stage.

### IV. Layered Tests: Unit, Invariants, End to End
Each layer has its own job; a feature uses every layer it touches.

- **Unit tests.** New business logic (tRPC procedures, entity access patterns) MUST ship with unit tests covering its main behavior and the rules it enforces (authorization, transactional guarantees).
- **Invariants.** A rule that spans records or writers (core-api, instructor-api, event handlers) MUST be written through a shared `core-table` helper that every writer calls, and MUST have a check in `core-table`'s `helpers/invariants/` plus a test that breaks it.
- **Impact check.** A plan MUST list the shared records the feature writes, or reads in a new way (counters, completions, enrolments, content items and the like), and for each name the existing invariants and tests that already cover it. Where the feature changes what a counted or related record means, the plan MUST extend those checks, not only add new ones, and `tasks.md` MUST carry a task for each check added or extended and its breaking test. A feature that touches no shared record says so.
- **End to end.** A change to a main user flow (signing in, building and publishing a course, enrolling, learning) MUST add or extend a scenario in `packages/e2e`. Scenarios MUST make their own users and uniquely named data, MUST NOT reset local data, and MUST keep the invariant check after every test. A new write that two users could race on SHOULD add a concurrency test.
- **Tests are a specification.** A failing test MUST be resolved by fixing the code, unless the spec or plan changes the behavior it covers. Weakening an existing test (loosening an assertion, deleting a case, adding `skip` or `only`, widening a mock or snapshot) is allowed only when a task names the behavior change that justifies it, and the PR description says so. Never edit a test just to turn it green. Invariants count as tests: a violated invariant means the write is wrong, so don't relax the check.

Rationale: unit tests cover logic, invariants cover data that no schema enforces, and end-to-end scenarios cover whole flows. A feature isn't done until each layer it touches passes.

### V. Single-Table Data Model via ElectroDB
All application data lives in the one `core-table` DynamoDB table, defined as ElectroDB entities under `packages/databases/core-table/src/entities/` and grouped into collections in `service.ts`. A feature MUST:

- Add a new record type as an entity in that table, not a second table.
- Design its access patterns up front, in the plan, and serve each user-facing request with a key or a declared index, never a scan. A scan is allowed only in tooling outside a user request (tests, invariant checks, local scripts, admin re-index jobs), and the plan MUST say where.
- Co-locate records read together under a shared partition key, with sort keys that make a parent's children a contiguous range (as `curriculum` does for course, module, lesson and content item).
- Add an index only for an access pattern the plan names, because indexes cost writes and storage.
- Reach the table through `@discava/core-table` (which resolves the client and table for local and deployed use alike), never through a raw DynamoDB client in an API.
- Consider the features registered with the table's stream router (`STREAM_FEATURES`) when it changes a record they read. Update the affected feature's registration if the change affects what it reacts to.

Rationale: single-table design fits only if access patterns are known and keys are planned. Retrofitting keys or indexes later means migrating data.

### VI. Secure by Default
Constructs MUST default to fully hardened settings (WAF, KMS encryption, and so on). Only a stage's config in `common/infra-config` may relax them, and `discava-production` is the hardened baseline.

Rationale: a relaxed default is a production hole waiting for a forgotten flag.

### VII. Change Freely Before Launch
Until production is live, there are no real users, links or data to keep compatible. Routes, APIs and data shapes MUST be changed outright: no redirects, deprecated aliases or fallbacks for old data. Fix development data by hand.

Rationale: compatibility code written now is dead weight at launch. Revisit this principle when production goes live.

### VIII. Repository Conventions
- Conventional Commits for commit and PR titles.
- Biome (not ESLint or Prettier) formats and lints.
- Code that isn't an entity or a package's setup goes in a `helpers/` folder, one file per entity or topic. No catch-all `utils.ts`.
- Buttons carry text labels only: no arrow icons. Icon-only controls and breadcrumb separators are fine.
- A browser-tested change saves screenshots of its key steps (and any failure) to the git-ignored `tmp/screenshots/pr-<number>/`. A change to what a user sees also takes them in its e2e scenario with `screenshot()`, which PR CI posts on the pull request (the `UI Screenshots` check enforces it).
- A change to what a user sees meets the UI rules in [`packages/websites/CLAUDE.md`](../../packages/websites/CLAUDE.md): the plan names the shared components it uses, and each story that changes a portal or `packages/common/shadcn` ends with a task to check its screens against that file.
- Docs are written in English only, under `docs/src/content/docs/en/`. The other locales are not kept in step with it.
- Runtime code shared by backend Lambdas goes in `common-server-utils`, and non-UI code shared by portals goes in `common-web-utils`. Code only one consumer uses stays beside it.

## Additional Constraints

- Stack composition stays within CloudFormation's 500-resource limit per stack. Stateful resources live in the `Data` stack.
- Constructs own one component's resources. `packages/infra` composes them into stacks.
- SPDX copyright headers are generator-managed and MUST NOT be edited by hand.

## Development Workflow

- Run `pnpm build` (or `pnpm nx affected --target build`) before pushing. CI's PR checks run lint, test and build on what changed.
- Follow DEVELOPMENT.md for the PR process. [CLAUDE.md](../../CLAUDE.md) holds the day-to-day commands and architecture notes; this constitution holds only the rules a plan must not break.
- Plans MUST pass the Constitution Check against the principles above, and any violation MUST be recorded in the plan's Complexity Tracking with a justification.
- Features are implemented by autonomous agents, each on its own branch and pull request, so a task list MUST NOT require a local stack, Docker or `pnpm dev`. The agent runs unit and component tests, lint, typecheck, `build` and `synth` itself. It writes the e2e and concurrency tests, but pull request CI runs them. A task that needs a running local stack or people (manual checks, timing, screen readers) MUST be marked `(human)` in `tasks.md` and is done by a reviewer before merge.
- Pull request CI is the gate. An agent MUST NOT merge, push to `main`, edit CI workflows, or weaken a test to make CI pass.

## Governance

This constitution supersedes other practices where they conflict. Amend it by pull request, with the rationale in the description. Versioning is semantic: MAJOR for removing or redefining a principle, MINOR for adding a principle or materially widening one, PATCH for clarifications. Reviewers MUST check that each PR complies.

**Version**: 1.3.0 | **Ratified**: 2026-11-07 | **Last Amended**: 2026-11-29
