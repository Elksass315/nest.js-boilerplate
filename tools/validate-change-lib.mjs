import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

/**
 * Files whose change can alter lint, format, or type-check results for files that did not change.
 * When one of them is in the diff, lint and format run over the whole repository instead of only
 * the changed files.
 */
const WHOLE_REPO_STATIC_CONFIG =
  /^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|\.npmrc|eslint\.config\.[cm]?js|\.prettierrc(\..+)?|\.prettierignore|prettier\.config\.[cm]?js|\.editorconfig|tsconfig(\..+)?\.json)$/;
const LINTABLE_FILE = /\.[cm]?[jt]s$/;
const DEFAULT_BASE_REFS = ['origin/develop', 'develop'];
const MAX_ARGUMENT_CHARS = 24_000;

export function normalizeChangedFiles(files) {
  return [
    ...new Set(files.map((file) => file.trim().replaceAll('\\', '/')).filter(Boolean)),
  ].sort();
}

export function requiresWholeRepoStaticChecks(files) {
  return normalizeChangedFiles(files).some((file) => WHOLE_REPO_STATIC_CONFIG.test(file));
}

export function selectLintFiles(files) {
  return normalizeChangedFiles(files).filter((file) => LINTABLE_FILE.test(file));
}

export function selectFocusedTestFiles(files) {
  return normalizeChangedFiles(files).filter(
    (file) => /^(src|test)\/.*\.ts$/.test(file) && !file.endsWith('.d.ts'),
  );
}

/** Split file arguments so one process command line stays well below the Windows limit. */
export function chunkFileArguments(files, maxChars = MAX_ARGUMENT_CHARS) {
  const chunks = [];
  let current = [];
  let length = 0;
  for (const file of files) {
    if (current.length > 0 && length + file.length + 1 > maxChars) {
      chunks.push(current);
      current = [];
      length = 0;
    }
    current.push(file);
    length += file.length + 1;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

/**
 * Group missing documentation companions by the file the author must edit, so every violation is
 * printed at once with the exact path to change.
 */
export function formatDocumentationViolations(violations, fileExists = () => true) {
  const reasonsByFile = new Map();
  for (const { reason, requiredFile } of violations) {
    const reasons = reasonsByFile.get(requiredFile) ?? [];
    if (!reasons.includes(reason)) reasons.push(reason);
    reasonsByFile.set(requiredFile, reasons);
  }
  const lines = [...reasonsByFile.entries()].map(
    ([requiredFile, reasons]) =>
      `  - ${fileExists(requiredFile) ? 'Edit' : 'Create'} ${requiredFile}  (because ${reasons.join('; ')})`,
  );
  return [
    `Documentation companion missing: ${reasonsByFile.size} file(s) must be changed in this same diff.`,
    ...lines,
    'Update each file above to describe the change, then rerun. No other gate ran yet.',
  ].join('\n');
}

function defaultGit(args) {
  const result = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw result.error;
  return { status: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

/**
 * Resolve the commit the change is measured from: the merge-base of HEAD with the first available
 * integration ref, so committed work on the branch stays visible. Falls back to HEAD (uncommitted
 * changes only) when no integration ref exists, for example in a fresh clone without remotes.
 */
export function resolveDiffBase({ git = defaultGit, baseRefs = DEFAULT_BASE_REFS } = {}) {
  for (const ref of baseRefs) {
    const verified = git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
    if (verified.status !== 0) continue;
    const mergeBase = git(['merge-base', 'HEAD', ref]);
    const commit = mergeBase.stdout.trim();
    if (mergeBase.status === 0 && commit) {
      return { commit, description: `merge-base with ${ref} (${commit.slice(0, 10)})` };
    }
  }
  return {
    commit: 'HEAD',
    description: `HEAD; ${baseRefs.join(' and ')} not found, so only uncommitted work is checked`,
  };
}

function splitNul(output) {
  return output.split('\0').filter(Boolean);
}

/** Changed files = commits since the base + staged + unstaged + untracked (deletions excluded). */
export function collectChangedFiles({ git = defaultGit, baseRefs } = {}) {
  const base = resolveDiffBase({ git, baseRefs });
  const diff = git(['diff', '--name-only', '-z', '--diff-filter=ACMR', base.commit]);
  if (diff.status !== 0) {
    throw new Error(diff.stderr.trim() || `Unable to diff against ${base.commit}`);
  }
  const untracked = git(['ls-files', '--others', '--exclude-standard', '-z']);
  if (untracked.status !== 0) {
    throw new Error(untracked.stderr.trim() || 'Unable to list untracked files');
  }
  return {
    base,
    files: normalizeChangedFiles([...splitNul(diff.stdout), ...splitNul(untracked.stdout)]),
  };
}

/** Resolve a package binary to `node <script>` so it runs without a shell on Windows and Linux. */
export function packageBinary(root, packageName, binName = packageName) {
  const manifestPath = path.join(root, 'node_modules', packageName, 'package.json');
  if (!existsSync(manifestPath)) {
    throw new Error(`${packageName} is not installed; run pnpm install --frozen-lockfile`);
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const relative = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.[binName];
  if (!relative) throw new Error(`${packageName} does not expose a ${binName} binary`);
  return [process.execPath, path.join(root, 'node_modules', packageName, relative)];
}

export function buildChangeValidationPlan(inputFiles) {
  const files = normalizeChangedFiles(inputFiles);
  const matches = (pattern) => files.some((file) => pattern.test(file));
  const focusedTestFiles = selectFocusedTestFiles(files);
  const conditionalScripts = [];
  const documentationRequirements = [];

  const requireChanged = (reason, requiredFiles) => {
    for (const requiredFile of requiredFiles) {
      documentationRequirements.push({ reason, requiredFile });
    }
  };

  const changedFeatureNames = [
    ...new Set(
      files.flatMap((file) => {
        const match = /^src\/modules\/([^/]+)\/(?!.*(?:\.spec\.ts|\.test\.ts)$)/.exec(file);
        return match?.[1] ? [match[1]] : [];
      }),
    ),
  ];

  for (const featureName of changedFeatureNames) {
    requireChanged(`feature "${featureName}" changed`, [
      `docs/01-backend/modules/${featureName}.md`,
    ]);
  }

  if (matches(/^src\/config\/(?!.*(?:\.spec\.ts|\.test\.ts)$)/)) {
    requireChanged('runtime configuration changed', [
      '.env.example',
      'docs/01-backend/configuration.md',
    ]);
  }
  if (matches(/^(src\/common\/(pagination|swagger)\/|tools\/check-api-contracts\.mjs$)/)) {
    requireChanged('shared API contract or pagination behavior changed', [
      'docs/02-api/openapi-standard.md',
      'docs/02-api/pagination-standard.md',
    ]);
  }
  if (matches(/^src\/core\/errors\/(?!.*(?:\.spec\.ts|\.test\.ts)$)/)) {
    requireChanged('global error behavior changed', [
      'docs/01-backend/error-handling.md',
      'docs/02-api/error-catalog.md',
    ]);
  }
  if (matches(/^(src\/i18n\/|tools\/check-translations\.mjs$)/)) {
    requireChanged('internationalization behavior changed', [
      'docs/01-backend/internationalization.md',
    ]);
  }
  if (matches(/^(src\/database\/|tools\/(migration|seed)[^/]*\.mjs$)/)) {
    requireChanged('database, migration, or seed behavior changed', [
      'docs/01-backend/database.md',
    ]);
  }
  if (matches(/^(compose(\..+)?\.ya?ml$|docker\/|Dockerfile$)/)) {
    requireChanged('container or Compose behavior changed', ['docs/04-deployment/docker.md']);
  }
  if (matches(/^(\.github\/workflows\/|Jenkinsfile$)/)) {
    requireChanged('CI/CD behavior changed', ['docs/04-deployment/ci-cd.md']);
  }
  if (
    matches(
      /^(AGENTS\.md$|src\/modules\/AGENTS\.md$|\.agents\/skills\/|\.husky\/pre-(?:commit|push)$|tools\/(?:validate-change(?:-lib)?|check-fast)(?:\.test)?\.mjs$)/,
    )
  ) {
    requireChanged('agent or validation policy changed', ['docs/03-dev-process/review-process.md']);
  }

  if (
    matches(
      /^(src\/(modules|core|common|shared|types)\/|tools\/(check-architecture|check-api-contracts|check-capabilities|project-capabilities|scaffold-feature)|\.dependency-cruiser\.cjs$)/,
    )
  ) {
    conditionalScripts.push('arch:check');
  }
  if (
    matches(
      /^(src\/i18n\/|src\/core\/errors\/|src\/config\/i18n\.|tools\/check-translations\.mjs$)/,
    )
  ) {
    conditionalScripts.push('i18n:check');
  }
  if (
    matches(
      /^(docs\/|AGENTS\.md$|src\/modules\/AGENTS\.md$|\.agents\/skills\/|src\/(modules|config|core|database)\/|src\/common\/(swagger|pagination)\/|compose\.|docker\/|Jenkinsfile$|\.github\/workflows\/)/,
    )
  ) {
    conditionalScripts.push('docs:check');
  }
  if (matches(/^(tools\/|\.agents\/skills\/|AGENTS\.md$|src\/modules\/AGENTS\.md$)/)) {
    conditionalScripts.push('test:tools');
  }
  if (matches(/^(package\.json$|pnpm-lock\.yaml$|pnpm-workspace\.yaml$|\.npmrc$)/)) {
    conditionalScripts.push('deps:check', 'deps:duplicates:check', 'licenses:check', 'audit:prod');
  }
  if (matches(/^(compose(\..+)?\.ya?ml$|docker\/)/)) {
    conditionalScripts.push('docker:config');
  }

  const documentationViolations = documentationRequirements.filter(
    ({ requiredFile }) => !files.includes(requiredFile),
  );

  return {
    files,
    formatFiles: files,
    lintFiles: selectLintFiles(files),
    wholeRepoStaticChecks: requiresWholeRepoStaticChecks(files),
    fullUnitSuite: matches(/^jest\.config\.[cm]?js$/),
    focusedTestFiles,
    conditionalScripts,
    documentationRequirements,
    documentationViolations,
  };
}

/** Shared tsc arguments: the incremental build info lives outside dist/ so `nest build` keeps it. */
export const TYPECHECK_ARGS = [
  '--noEmit',
  '-p',
  'tsconfig.json',
  '--tsBuildInfoFile',
  'node_modules/.cache/tsc/tsconfig.tsbuildinfo',
];
export const ESLINT_CACHE_ARGS = [
  '--cache',
  '--cache-location',
  'node_modules/.cache/eslint/',
  '--cache-strategy',
  'content',
];

/**
 * Runs named gate steps, records pass/fail and duration, and prints one summary at the end so a
 * single run reports every failing gate instead of stopping at the first one.
 */
export function createGateRunner({ root, title }) {
  const results = [];
  const spawnTool = (command, args, { capture = false } = {}) => {
    const result = spawnSync(command, args, {
      cwd: root,
      env: process.env,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    });
    if (result.error) throw result.error;
    return { ok: result.status === 0, stdout: result.stdout ?? '' };
  };

  return {
    step(name, action) {
      process.stdout.write(`\n> ${name}\n`);
      const started = performance.now();
      const ok = action(spawnTool) !== false;
      const seconds = (performance.now() - started) / 1000;
      results.push({ name, ok, seconds });
      return ok;
    },
    skip(name, reason) {
      process.stdout.write(`\n> ${name}: skipped (${reason})\n`);
      results.push({ name, ok: true, seconds: 0, skipped: reason });
    },
    finish() {
      const failed = results.filter(({ ok }) => !ok);
      const lines = results.map(
        ({ name, ok, seconds, skipped }) =>
          `  ${skipped ? 'skip' : ok ? 'pass' : 'FAIL'}  ${name}${skipped ? '' : ` (${seconds.toFixed(1)}s)`}`,
      );
      process.stdout.write(`\n${title} summary:\n${lines.join('\n')}\n`);
      if (failed.length > 0) {
        process.stderr.write(
          `${title} failed: ${failed.map(({ name }) => name).join(', ')}. Fix the output above and rerun.\n`,
        );
        process.exitCode = 1;
      }
      return failed.length === 0;
    },
  };
}

/** Prettier over the changed files: `write` rewrites and lists the files it changed, `check` fails. */
export function prettierStep({ root, files, mode }) {
  const prettier = packageBinary(root, 'prettier');
  return (spawnTool) => {
    let ok = true;
    const rewritten = [];
    for (const chunk of chunkFileArguments(files)) {
      const modeArgs = mode === 'write' ? ['--write', '--list-different'] : ['--check'];
      const result = spawnTool(
        prettier[0],
        [prettier[1], ...modeArgs, '--ignore-unknown', '--no-error-on-unmatched-pattern', ...chunk],
        { capture: mode === 'write' },
      );
      if (mode === 'write') rewritten.push(...result.stdout.split(/\r?\n/).filter(Boolean));
      ok = ok && result.ok;
    }
    if (mode === 'write') {
      process.stdout.write(
        rewritten.length > 0
          ? `Prettier rewrote ${rewritten.length} file(s); review and keep these edits:\n${rewritten
              .map((file) => `  - ${file}`)
              .join('\n')}\n`
          : 'All changed files already use Prettier code style.\n',
      );
    }
    return ok;
  };
}

/** ESLint with a content-keyed cache over the given files, or the whole repository when null. */
export function eslintStep({ root, files }) {
  const eslint = packageBinary(root, 'eslint');
  return (spawnTool) => {
    const targets = files === null ? [['.']] : chunkFileArguments(files);
    let ok = true;
    for (const chunk of targets) {
      const result = spawnTool(eslint[0], [
        eslint[1],
        ...ESLINT_CACHE_ARGS,
        '--max-warnings',
        '0',
        '--no-warn-ignored',
        ...chunk,
      ]);
      ok = ok && result.ok;
    }
    return ok;
  };
}

export function typecheckStep({ root }) {
  const tsc = packageBinary(root, 'typescript', 'tsc');
  return (spawnTool) => spawnTool(tsc[0], [tsc[1], ...TYPECHECK_ARGS]).ok;
}

/** Jest with parallel workers: related tests for the given files, or the whole suite when null. */
export function jestStep({ root, files }) {
  const jest = packageBinary(root, 'jest');
  // A selection too long for one command line runs the whole suite rather than skipping tests.
  const related = files !== null && chunkFileArguments(files).length === 1 ? files : null;
  return (spawnTool) => {
    const selection =
      related === null ? [] : ['--findRelatedTests', ...related, '--passWithNoTests'];
    return spawnTool(jest[0], [jest[1], '--bail', ...selection]).ok;
  };
}
