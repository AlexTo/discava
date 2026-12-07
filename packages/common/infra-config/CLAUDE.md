# CLAUDE.md: packages/common/infra-config

Loaded when working in `packages/common/infra-config`. The repo-wide rules are in the root [CLAUDE.md](../../../CLAUDE.md); how the stacks use this config is in `packages/infra/CLAUDE.md`.

Per-stage deployment config (credentials, region, which security features are on), and the one definition of the local portals' ports and origins (`local-portals`, imported per module as `@discava/common-infra-config/local-portals` by the stacks, constructs, local dev, e2e and the portals' vite configs).

The stages themselves are defined in `src/stages.config.ts`; `packages/infra/CLAUDE.md` says how to add one.

## Course review setting

`courseReview.required` (per stage, in `src/stages.config.ts`) decides whether a draft course reaches learners only through an administrator's approval. It is `true` on the platform's own stages. On a trial stage `DISCAVA_DEVELOPMENT_COURSE_REVIEW_REQUIRED=false` turns it off; under `pnpm dev`, `DISCAVA_COURSE_REVIEW_SETTINGS_REQUIRED=false` does.

With it `false`, instructors publish a draft directly (`course.publish` writes a `published` event), and `course.view` returns `review.required: false`, so the instructor portal shows "Publish" for a draft. Takedown works as before; the instructor's action on a taken-down course reads "Ask for it to be restored" and still puts the course in the administrators' queue.

Switching it on leaves published courses published (FR-024): only drafts need review from then on. The design page's "Stage setting" section repeats this once `docs/src/content/docs/en/design/course-review.mdx` exists (T043).
