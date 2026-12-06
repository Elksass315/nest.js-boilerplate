import assert from 'node:assert/strict';
import test from 'node:test';

import { needsTypecheck, parseCheckFastArguments } from './check-fast.mjs';
import { buildChangeValidationPlan } from './validate-change-lib.mjs';

test('parses check mode and an explicit base ref', () => {
  assert.deepEqual(parseCheckFastArguments([]), {
    mode: 'write',
    baseRefs: undefined,
    help: false,
    files: [],
  });
  assert.deepEqual(parseCheckFastArguments(['--check', '--base', 'origin/main']), {
    mode: 'check',
    baseRefs: ['origin/main'],
    help: false,
    files: [],
  });
  assert.deepEqual(parseCheckFastArguments(['--base=main']).baseRefs, ['main']);
  assert.throws(() => parseCheckFastArguments(['--base']), /requires a Git ref/);
  assert.throws(() => parseCheckFastArguments(['--fix']), /Unknown argument/);
});

test('accepts an explicit file list for delegated agents', () => {
  assert.deepEqual(parseCheckFastArguments(['--', 'src/a.ts', 'docs/b.md']).files, [
    'src/a.ts',
    'docs/b.md',
  ]);
});

test('skips type checking for documentation-only and script-only changes', () => {
  assert.equal(needsTypecheck(buildChangeValidationPlan(['docs/README.md'])), false);
  assert.equal(needsTypecheck(buildChangeValidationPlan(['tools/docker.mjs'])), false);
  assert.equal(needsTypecheck(buildChangeValidationPlan(['src/main.ts'])), true);
  assert.equal(needsTypecheck(buildChangeValidationPlan(['src/i18n/en/errors.json'])), true);
  assert.equal(needsTypecheck(buildChangeValidationPlan(['tsconfig.build.json'])), true);
});
