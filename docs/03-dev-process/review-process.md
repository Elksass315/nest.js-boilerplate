# Pull-Request Review

Reviewers verify architecture boundaries, controller/service/repository ownership, validation,
error safety, logging/redaction, migrations, dependency necessity, tests, and documentation parity.
New seed files must use a millisecond Unix-epoch timestamp prefix rather than a hand-picked
sequential number (see `docs/01-backend/database.md`); flag a sequential seed filename as a
merge-conflict risk across feature branches. `pnpm arch:check` rejects any seed file whose prefix is
not a 13-digit timestamp.

For every API route, reviewers compare implementation, DTOs, tests, Swagger, and module docs:

- explicit controller version;
- all reachable success and error statuses;
- exact stable error codes and client-visible messages;
- concrete response examples;
- named examples for each meaningfully different accepted request body.

File-consumer reviews additionally reject generic upload endpoints, unauthenticated stateful tus
requests, client-selected storage keys, public-by-default files, direct provider/repository/entity
imports, and missing purpose limits. Review correlation propagation through uploads, workers,
cleanup, provider migration, and owning-feature audits, plus matching configuration, Compose,
migration, Swagger, tests, and module documentation.

Image-consumer reviews additionally require byte-bounded decoding, detected-format verification,
dimension and decoded-pixel limits, animation rejection where unsupported, and safe re-encoding
before publication. Raw uploads must never become public business assets.

## Validation stages

Use `pnpm check:fast` while iterating. It looks at the files changed since the merge-base with
`origin/develop` plus staged, unstaged, and untracked work (or only the files passed after `--`). It
rewrites them with Prettier, lints them with a content-keyed ESLint cache, runs one incremental
`tsc --noEmit -p tsconfig.json`, and runs `jest --findRelatedTests --bail` with parallel workers. It
skips the build and the architecture, documentation, and dependency gates. Delegated or sub-agents
run only `pnpm check:fast -- <their files>`.

Use `pnpm validate:change` once before each commit or handoff; the orchestrating agent runs it once at
the end of delegated work. It uses the same changed-file set. It first prints every missing
documentation companion at once, naming each file to edit or create, and stops before any slow gate.
It then rewrites changed files with Prettier and lists the files it rewrote, lints the changed files,
type-checks the whole project, runs related Jest tests in parallel (the whole suite when the Jest
config changes), and runs the architecture, i18n, documentation, tooling, dependency, and Compose
gates selected from the diff. A change to `package.json`, the lockfile, ESLint, Prettier, or any
`tsconfig*.json` widens lint and format to the whole repository. When `origin/develop` is missing,
the command falls back to a local `develop` branch, then to uncommitted work only. Pass `--base <ref>`
to measure from another branch.

`validate:change` does not run `pnpm typecheck` or `pnpm build`. `tsconfig.build.json` extends
`tsconfig.json` with the same compiler options and only adds `test` and `**/*.spec.ts` to `exclude`,
so the `tsconfig.json` program type-checks every file the build compiles. Because `declaration` is
on, `tsc --noEmit` also reports declaration-emit errors. Both commands still run in CI and in full
`pnpm validate`. Lint on changed files cannot see a type-aware lint error that a change causes in an
unchanged file; the whole-repo `lint` in CI catches it.

Run full `pnpm validate` once before a PR for broad, security-sensitive, or dependency changes, and
before cutting a release. Never run full `pnpm validate` or the full e2e suite in the inner loop; run
focused e2e files only. Diff selection never removes relevant external e2e, migration, seed, worker,
SMTP, or Docker verification. Run long commands in the background and wait for them to finish rather
than using sleep or polling loops.

The pre-push hook runs `pnpm validate:pre-push`: the branch write check plus `check:fast --check`,
which checks formatting without rewriting files. CI is the mandatory gate for every repository-wide
check on each pull request to `develop` or `main`:

| Check                                               | check:fast       | validate:change       | Git hooks                   | CI on PR              | Full validate |
| --------------------------------------------------- | ---------------- | --------------------- | --------------------------- | --------------------- | ------------- |
| Branch write safety (`branch:write-check`)          | -                | -                     | pre-commit, pre-push        | -                     | -             |
| Commit message (`commitlint`)                       | -                | -                     | commit-msg                  | -                     | -             |
| Prettier                                            | changed, rewrite | changed, rewrite      | pre-commit staged; pre-push | whole `format:check`  | whole         |
| ESLint                                              | changed, cached  | changed, cached       | pre-commit staged; pre-push | whole `lint`          | whole         |
| Whole-repo Prettier and ESLint after config changes | yes              | yes                   | pre-push                    | yes                   | yes           |
| `typecheck:all` (`tsconfig.json`)                   | TS/JSON changes  | yes                   | pre-push (TS/JSON changes)  | yes                   | yes           |
| `typecheck` (`tsconfig.build.json`)                 | via above        | via above             | -                           | yes                   | yes           |
| Related Jest tests                                  | yes              | yes                   | pre-push                    | via full suite        | -             |
| Full unit suite and coverage floor (`test:cov`)     | -                | Jest config changes   | -                           | yes                   | yes           |
| Changed-line coverage (`coverage:changed`)          | -                | -                     | -                           | yes                   | yes           |
| Tool tests (`test:tools`)                           | -                | tools/agent changes   | -                           | yes                   | yes           |
| Build (`nest build`)                                | -                | -                     | -                           | yes                   | yes           |
| Documentation companion files                       | -                | yes, reported first   | -                           | reviewers (this page) | -             |
| `arch:check`                                        | -                | governed code changes | -                           | yes                   | yes           |
| `i18n:check`                                        | -                | i18n/error changes    | -                           | yes                   | yes           |
| `docs:check`                                        | -                | docs/policy changes   | -                           | yes                   | yes           |
| `runtime-images:check`, `deployment:check`          | -                | -                     | -                           | yes                   | yes           |
| `readiness:check`                                   | -                | -                     | -                           | yes                   | yes           |
| `deps:check`, `deps:duplicates:check`               | -                | manifest changes      | -                           | yes                   | yes           |
| `licenses:check`, `audit:prod`                      | -                | manifest changes      | -                           | yes                   | yes           |
| Compose models (`docker:config`)                    | -                | Compose changes       | -                           | container job         | -             |
| OpenAPI generate and lint, migrations, seeds, e2e   | -                | -                     | -                           | yes                   | -             |
| Secret scan, dependency review, image build + scan  | -                | -                     | -                           | yes                   | -             |

Earlier, the pre-push hook also ran whole-repo format and lint, both type checks, `arch:check`,
`i18n:check`, `docs:check`, `runtime-images:check`, `deployment:check`, the full unit suite,
`test:tools`, and the build. Each of these runs in the CI quality job on every pull request.
`typecheck:all` and `readiness:check` were added to CI for this. Removing them from the hook
therefore drops nothing before code reaches `develop` or `main`.

Tools and tool tests that create or modify a fixture repository (temporary `git init`, `git config`,
`git commit`) must go through `tools/git-env.mjs`. Git exports `GIT_DIR`, `GIT_WORK_TREE`, and
`GIT_INDEX_FILE` to hooks, and a fixture command that inherits them writes into the real repository
(for example `core.bare` or `user.name`). The helper strips every `GIT_*` variable and requires an
explicit `cwd`; `tools/git-env.test.mjs` guards this with a decoy repository.

Missing or stale documentation blocks merge. Exceptions require an owner, rationale, expiring due
date, and tracked remediation—not an unchecked promise to update later.

**Navigation:** [Previous: Commit Standard](commit-standard.md) | [Documentation Index](../README.md) | [Next: Docker Workflow](../04-deployment/docker.md)
