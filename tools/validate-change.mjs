import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import {
  buildChangeValidationPlan,
  collectChangedFiles,
  createGateRunner,
  eslintStep,
  formatDocumentationViolations,
  jestStep,
  prettierStep,
  typecheckStep,
} from './validate-change-lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);

const baseIndex = process.argv.indexOf('--base');
const baseRefs = baseIndex > -1 ? [process.argv[baseIndex + 1]] : undefined;
if (baseRefs && !baseRefs[0]) {
  process.stderr.write('validate:change: --base requires a Git ref\n');
  process.exit(1);
}

const { base, files } = collectChangedFiles({ baseRefs });
const plan = buildChangeValidationPlan(files);

process.stdout.write(
  `Smart validation: ${plan.files.length} changed file(s) since ${base.description}; conditional gates: ${
    plan.conditionalScripts.join(', ') || 'none'
  }\n`,
);

// Documentation companions are the cheapest and most common failure: report them all first, before
// any slow gate runs, naming the exact file to edit for each one.
if (plan.documentationViolations.length > 0) {
  process.stderr.write(
    `\n${formatDocumentationViolations(plan.documentationViolations, (file) =>
      existsSync(path.join(root, file)),
    )}\n`,
  );
  process.exit(1);
}

const pnpmCli = process.env.npm_execpath;
const pnpmExecutable = pnpmCli
  ? process.execPath
  : process.platform === 'win32'
    ? 'pnpm.cmd'
    : 'pnpm';
const pnpmPrefix = pnpmCli ? [pnpmCli] : [];
const runPnpmScript = (script) => () => {
  const result = spawnSync(pnpmExecutable, [...pnpmPrefix, script], {
    cwd: root,
    stdio: 'inherit',
    env: process.env,
    shell: !pnpmCli && process.platform === 'win32',
  });
  if (result.error) throw result.error;
  return result.status === 0;
};

const runner = createGateRunner({ root, title: 'validate:change' });

if (plan.formatFiles.length > 0) {
  runner.step(
    `prettier --write (${plan.formatFiles.length} changed file(s))`,
    prettierStep({ root, files: plan.formatFiles, mode: 'write' }),
  );
}
if (plan.wholeRepoStaticChecks) {
  runner.step(
    'prettier --check . (whole repo: lint/format config changed)',
    prettierStep({
      root,
      files: ['.'],
      mode: 'check',
    }),
  );
  runner.step(
    'eslint --cache . (whole repo: lint/format config changed)',
    eslintStep({
      root,
      files: null,
    }),
  );
} else if (plan.lintFiles.length > 0) {
  runner.step(
    `eslint --cache (${plan.lintFiles.length} changed file(s))`,
    eslintStep({ root, files: plan.lintFiles }),
  );
} else runner.skip('eslint', 'no lintable file changed');

// tsconfig.json includes every file tsconfig.build.json does (src/ plus specs, test/, and tools/)
// with identical compiler options, and tsc reports declaration-emit diagnostics under --noEmit, so
// one incremental project-wide check covers both `typecheck` and the type side of `build`.
runner.step('tsc --noEmit -p tsconfig.json (incremental)', typecheckStep({ root }));

if (plan.fullUnitSuite) {
  runner.step('jest (full unit suite: Jest config changed)', jestStep({ root, files: null }));
} else if (plan.focusedTestFiles.length > 0) {
  runner.step(
    `jest --findRelatedTests (${plan.focusedTestFiles.length} changed file(s))`,
    jestStep({ root, files: plan.focusedTestFiles }),
  );
} else runner.skip('jest', 'no src/ or test/ TypeScript file changed');

for (const script of plan.conditionalScripts) {
  runner.step(`pnpm ${script}`, runPnpmScript(script));
}

runner.finish();
