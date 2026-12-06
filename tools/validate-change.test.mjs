import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildChangeValidationPlan,
  chunkFileArguments,
  collectChangedFiles,
  formatDocumentationViolations,
  normalizeChangedFiles,
  requiresWholeRepoStaticChecks,
  resolveDiffBase,
} from './validate-change-lib.mjs';

test('normalizes and deduplicates changed paths', () => {
  assert.deepEqual(normalizeChangedFiles(['src\\modules\\users.ts', '', 'src/modules/users.ts']), [
    'src/modules/users.ts',
  ]);
});

test('selects architecture, documentation, and focused tests for feature code', () => {
  const plan = buildChangeValidationPlan([
    'src/modules/users/users.controller.ts',
    'src/modules/users/users.controller.spec.ts',
    'docs/01-backend/modules/users.md',
  ]);

  assert.deepEqual(plan.focusedTestFiles, [
    'src/modules/users/users.controller.spec.ts',
    'src/modules/users/users.controller.ts',
  ]);
  assert.deepEqual(plan.conditionalScripts, ['arch:check', 'docs:check']);
  assert.deepEqual(plan.documentationViolations, []);
});

test('requires authoritative documentation for registered error changes', () => {
  const plan = buildChangeValidationPlan(['src/core/errors/error-definitions.ts']);

  assert.deepEqual(plan.conditionalScripts, ['arch:check', 'i18n:check', 'docs:check']);
  assert.deepEqual(plan.documentationViolations, [
    {
      reason: 'global error behavior changed',
      requiredFile: 'docs/01-backend/error-handling.md',
    },
    {
      reason: 'global error behavior changed',
      requiredFile: 'docs/02-api/error-catalog.md',
    },
  ]);
});

test('selects package hygiene only for dependency manifests', () => {
  const plan = buildChangeValidationPlan(['package.json', 'pnpm-lock.yaml']);

  assert.deepEqual(plan.conditionalScripts, [
    'deps:check',
    'deps:duplicates:check',
    'licenses:check',
    'audit:prod',
  ]);
});

test('selects tooling and Compose validation without unrelated gates', () => {
  const plan = buildChangeValidationPlan([
    'tools/docker.mjs',
    'compose.dev.yaml',
    'docs/04-deployment/docker.md',
  ]);

  assert.deepEqual(plan.conditionalScripts, ['docs:check', 'test:tools', 'docker:config']);
  assert.deepEqual(plan.documentationViolations, []);
});

test('requires configuration environment and documentation companions', () => {
  const plan = buildChangeValidationPlan(['src/config/swagger.config.ts', '.env.example']);

  assert.deepEqual(plan.documentationViolations, [
    {
      reason: 'runtime configuration changed',
      requiredFile: 'docs/01-backend/configuration.md',
    },
  ]);
});

test('treats the validation tooling and push hooks as validation policy', () => {
  for (const file of [
    'tools/validate-change.mjs',
    'tools/validate-change-lib.mjs',
    'tools/validate-change.test.mjs',
    'tools/check-fast.mjs',
    'tools/check-fast.test.mjs',
    '.husky/pre-push',
    '.husky/pre-commit',
  ]) {
    assert.deepEqual(
      buildChangeValidationPlan([file]).documentationViolations,
      [
        {
          reason: 'agent or validation policy changed',
          requiredFile: 'docs/03-dev-process/review-process.md',
        },
      ],
      file,
    );
  }
  assert.deepEqual(buildChangeValidationPlan(['.husky/post-commit']).documentationViolations, []);
});

test('lints and formats only changed files unless static-analysis config changed', () => {
  const plan = buildChangeValidationPlan([
    'src/modules/users/users.service.ts',
    'tools/docker.mjs',
    'commitlint.config.cjs',
    'docs/01-backend/modules/users.md',
    'src/i18n/en/errors.json',
  ]);

  assert.deepEqual(plan.lintFiles, [
    'commitlint.config.cjs',
    'src/modules/users/users.service.ts',
    'tools/docker.mjs',
  ]);
  assert.deepEqual(plan.formatFiles, plan.files);
  assert.equal(plan.wholeRepoStaticChecks, false);
  assert.equal(plan.fullUnitSuite, false);
});

test('widens lint and format to the whole repo for shared static-analysis config', () => {
  for (const file of [
    'package.json',
    'pnpm-lock.yaml',
    'eslint.config.mjs',
    '.prettierrc.json',
    '.prettierignore',
    'tsconfig.json',
    'tsconfig.build.json',
    'tsconfig.dev.api.json',
  ]) {
    assert.equal(requiresWholeRepoStaticChecks([file]), true, file);
  }
  assert.equal(requiresWholeRepoStaticChecks(['docs/package.json', 'src/tsconfig.ts']), false);
  assert.equal(buildChangeValidationPlan(['jest.config.cjs']).fullUnitSuite, true);
});

test('keeps declaration files out of focused Jest selection but lints them', () => {
  const plan = buildChangeValidationPlan(['src/types/express.d.ts']);
  assert.deepEqual(plan.focusedTestFiles, []);
  assert.deepEqual(plan.lintFiles, ['src/types/express.d.ts']);
});

test('chunks long file argument lists without dropping or reordering files', () => {
  const files = Array.from({ length: 10 }, (_, index) => `src/file-${index}.ts`);
  const chunks = chunkFileArguments(files, 40);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.join(' ').length <= 40));
  assert.deepEqual(chunks.flat(), files);
  assert.deepEqual(chunkFileArguments([]), []);
});

test('prints every documentation violation grouped by the exact file to edit', () => {
  const message = formatDocumentationViolations(
    [
      { reason: 'feature "billing" changed', requiredFile: 'docs/01-backend/modules/billing.md' },
      { reason: 'runtime configuration changed', requiredFile: 'docs/01-backend/configuration.md' },
      { reason: 'database changed', requiredFile: 'docs/01-backend/configuration.md' },
    ],
    (file) => file !== 'docs/01-backend/modules/billing.md',
  );

  assert.match(message, /2 file\(s\) must be changed/);
  assert.match(
    message,
    /Create docs\/01-backend\/modules\/billing\.md {2}\(because feature "billing" changed\)/,
  );
  assert.match(
    message,
    /Edit docs\/01-backend\/configuration\.md {2}\(because runtime configuration changed; database changed\)/,
  );
});

function fakeGit(responses) {
  const calls = [];
  const git = (args) => {
    calls.push(args.join(' '));
    const key = Object.keys(responses).find((prefix) => args.join(' ').startsWith(prefix));
    return key === undefined
      ? { status: 1, stdout: '', stderr: 'unknown' }
      : { status: 0, stdout: responses[key], stderr: '' };
  };
  return { git, calls };
}

test('diffs against the merge-base with origin/develop so committed work stays visible', () => {
  const { git, calls } = fakeGit({
    'rev-parse --verify --quiet origin/develop^{commit}': 'abc\n',
    'merge-base HEAD origin/develop': '0123456789abcdef\n',
    'diff --name-only -z --diff-filter=ACMR 0123456789abcdef': 'src/a.ts\0docs/b.md\0',
    'ls-files --others --exclude-standard -z': 'src/new.ts\0src/a.ts\0',
  });

  const { base, files } = collectChangedFiles({ git });

  assert.equal(base.commit, '0123456789abcdef');
  assert.match(base.description, /merge-base with origin\/develop/);
  assert.deepEqual(files, ['docs/b.md', 'src/a.ts', 'src/new.ts']);
  assert.ok(calls.includes('diff --name-only -z --diff-filter=ACMR 0123456789abcdef'));
});

test('falls back to a local develop branch, then to HEAD, when origin/develop is absent', () => {
  const local = fakeGit({
    'rev-parse --verify --quiet develop^{commit}': 'def\n',
    'merge-base HEAD develop': 'fedcba\n',
  });
  assert.equal(resolveDiffBase({ git: local.git }).commit, 'fedcba');

  const none = fakeGit({});
  const base = resolveDiffBase({ git: none.git });
  assert.equal(base.commit, 'HEAD');
  assert.match(base.description, /only uncommitted work is checked/);
});

test('honours an explicit base ref', () => {
  const { git } = fakeGit({
    'rev-parse --verify --quiet main^{commit}': 'main\n',
    'merge-base HEAD main': '999\n',
  });
  assert.equal(resolveDiffBase({ git, baseRefs: ['main'] }).commit, '999');
});

test('runs the architecture gate when its capability boundary tooling changes', () => {
  for (const file of ['tools/check-capabilities.mjs', 'tools/project-capabilities.mjs']) {
    assert.ok(buildChangeValidationPlan([file]).conditionalScripts.includes('arch:check'), file);
  }
});
