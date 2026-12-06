import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  buildChangeValidationPlan,
  collectChangedFiles,
  createGateRunner,
  eslintStep,
  jestStep,
  prettierStep,
  typecheckStep,
} from './validate-change-lib.mjs';

const USAGE = `Usage: pnpm check:fast [--check] [--base <ref>] [file ...]

Inner-loop gate over the files changed since the merge-base with origin/develop, plus staged,
unstaged, and untracked work, or over only the files listed (for a delegated agent that owns a
subset of the change). It formats changed files with Prettier (or only checks them with
--check), lints them with a cached ESLint run, type-checks the project once with incremental tsc,
and runs Jest tests related to changed TypeScript files in parallel. It does not build or run the
architecture, documentation, or dependency gates: run pnpm validate:change before commit/handoff.
`;

export function parseCheckFastArguments(argv) {
  const options = { mode: 'write', baseRefs: undefined, help: false, files: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--check') options.mode = 'check';
    else if (argument === '--help' || argument === '-h') options.help = true;
    else if (argument === '--base') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error('--base requires a Git ref');
      options.baseRefs = [value];
      index += 1;
    } else if (argument.startsWith('--base=')) {
      options.baseRefs = [argument.slice('--base='.length)];
    } else if (argument === '--') continue;
    else if (argument.startsWith('-')) throw new Error(`Unknown argument: ${argument}`);
    else options.files.push(argument);
  }
  return options;
}

function explicitFiles(inputs, root) {
  const files = inputs.map((input) => path.relative(root, path.resolve(input)));
  const missing = files.filter((file) => !existsSync(path.join(root, file)));
  if (missing.length > 0) throw new Error(`File(s) not found: ${missing.join(', ')}`);
  return { base: { description: 'the files listed on the command line' }, files };
}

/** Type checking is only relevant when TypeScript, JSON imports, or compiler config changed. */
export function needsTypecheck(plan) {
  return plan.wholeRepoStaticChecks || plan.files.some((file) => /\.(?:[cm]?ts|json)$/.test(file));
}

export function runCheckFast(argv, root) {
  const options = parseCheckFastArguments(argv);
  if (options.help) {
    process.stdout.write(USAGE);
    return true;
  }
  const { base, files } =
    options.files.length > 0
      ? explicitFiles(options.files, root)
      : collectChangedFiles({ baseRefs: options.baseRefs });
  const plan = buildChangeValidationPlan(files);
  process.stdout.write(
    `check:fast (${options.mode === 'write' ? 'auto-format' : 'check only'}): ${
      plan.files.length
    } changed file(s) since ${base.description}${
      plan.wholeRepoStaticChecks
        ? '; lint/format config changed, so lint and format cover the whole repo'
        : ''
    }\n`,
  );
  if (plan.files.length === 0) {
    process.stdout.write('Nothing changed; nothing to check.\n');
    return true;
  }

  const runner = createGateRunner({ root, title: 'check:fast' });
  runner.step(
    `prettier --${options.mode} (${plan.formatFiles.length} changed file(s))`,
    prettierStep({ root, files: plan.formatFiles, mode: options.mode }),
  );
  if (plan.wholeRepoStaticChecks) {
    runner.step(
      'prettier --check . (whole repo)',
      prettierStep({ root, files: ['.'], mode: 'check' }),
    );
  }

  if (plan.wholeRepoStaticChecks) {
    runner.step('eslint --cache . (whole repo)', eslintStep({ root, files: null }));
  } else if (plan.lintFiles.length > 0) {
    runner.step(
      `eslint --cache (${plan.lintFiles.length} changed file(s))`,
      eslintStep({ root, files: plan.lintFiles }),
    );
  } else runner.skip('eslint', 'no lintable file changed');

  if (needsTypecheck(plan)) {
    runner.step('tsc --noEmit -p tsconfig.json (incremental)', typecheckStep({ root }));
  } else runner.skip('tsc', 'no TypeScript, JSON, or compiler config changed');

  if (plan.focusedTestFiles.length > 0) {
    runner.step(
      `jest --findRelatedTests (${plan.focusedTestFiles.length} changed file(s))`,
      jestStep({ root, files: plan.focusedTestFiles }),
    );
  } else runner.skip('jest', 'no src/ or test/ TypeScript file changed');

  return runner.finish();
}

if (pathToFileURL(path.resolve(process.argv[1] ?? '')).href === import.meta.url) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  try {
    process.chdir(root);
    runCheckFast(process.argv.slice(2), root);
  } catch (error) {
    process.stderr.write(`check:fast: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
