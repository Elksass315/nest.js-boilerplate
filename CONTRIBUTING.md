# Contributing

## Branches

- `main`: production releases only.
- `develop`: integration branch for the next release.
- `feature/<kebab-case>`, `fix/<kebab-case>`, `refactor/<kebab-case>`, and
  `chore/<kebab-case>` branch from `develop` and squash back through a pull request.
- `release/<version>` branches from `develop`, deploys to staging, and merges into `main` and back
  into `develop` with merge commits.
- `hotfix/<kebab-case>` branches from `main` and merges into `main` and `develop` with merge commits.

Direct pushes to `main` and `develop` are prohibited. Required checks, review, resolved
conversations, and CODEOWNERS approval apply before merge.

Before making any repository change, confirm a writable short-lived branch:

```bash
git status --short --branch
pnpm branch:write-check
```

## Commits and releases

Use Conventional Commits:

```text
<type>(<scope>): <imperative description>
```

Allowed types are `build`, `chore`, `ci`, `docs`, `feat`, `fix`, `perf`, `refactor`, `revert`, and
`test`. Breaking changes use `!` or a `BREAKING CHANGE:` footer. Semantic Release creates the tag
and GitHub Release from commits reaching `main`; this private application is never published to npm.

## Optional local git hooks

The tracked `post-commit`, `post-checkout`, `post-merge`, and `post-rewrite` hooks only run a script
from the git-ignored `.husky/local/` directory when it exists. They contain no tool or machine paths.
Personal tooling such as graphify is therefore opt-in: after running `graphify hook install` in a
scratch copy (or writing your own), save its script as `.husky/local/<hook-name>` (for example
`.husky/local/post-commit`) in your clone. Never commit the contents of `.husky/local/`, and never
edit the tracked hook files to add tool-specific or absolute paths.

## Pull requests

Explain the outcome, compatibility, operational risk, migration/rollback behavior, and verification.
Add tests for changed behavior and update contracts, architecture, security, or operations docs in
the same change. API reviews compare DTO validation, controller behavior, complete Swagger
request/response examples, exact error codes/messages, tests, and module documentation. New
dependencies must be necessary, actively maintained, compatible with Node 24, license-approved,
and clean under the repository audit.

For broad, security-sensitive, or dependency changes, run the full gate once before requesting
review:

```bash
pnpm validate
```

While iterating, run `pnpm check:fast`. It formats the changed files with Prettier, lints them with a
cached ESLint run, type-checks once with incremental `tsc`, and runs the Jest tests related to the
changed files in parallel. Before each commit or handoff, run `pnpm validate:change` once.
Formatting, strict lint, type checking, and applicable focused tests are mandatory. The command
selects additional checks from the diff against the `origin/develop` merge-base and reports governed
changes that omit their authoritative documentation files before any slow gate runs. Never run full
`pnpm validate` or the full e2e suite in the inner loop; run focused e2e files only. Delegated agents
run only `pnpm check:fast -- <their files>`, and the orchestrating agent runs `pnpm validate:change`
once at the end. Run long commands in the background and wait for them to finish rather than
sleeping or polling.

The pre-push hook runs the branch check and `check:fast --check` over the pushed change. The full
unit suite, tool tests, build, and every repository-wide gate run in CI on each pull request; see
[the review process](docs/03-dev-process/review-process.md) for where each check runs.

Also run `pnpm test:e2e` with PostgreSQL and Redis for platform changes, and validate both Compose
models when Docker or deployment files change. CI is authoritative.
