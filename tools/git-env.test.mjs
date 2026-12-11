import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { execIsolatedGit, isolatedGitEnv, spawnIsolated } from './git-env.mjs';

test('strips every GIT_* variable and keeps the rest', () => {
  const env = isolatedGitEnv({ GIT_DIR: 'x', git_work_tree: 'y', GIT_INDEX_FILE: 'z', KEEP: '1' });
  assert.deepEqual(env, { KEEP: '1' });
});

test('requires an explicit cwd', () => {
  assert.throws(() => execIsolatedGit(['status'], undefined), /explicit cwd/);
});

test('fixture git operations never touch a repository named by an inherited GIT_DIR', () => {
  const sandbox = mkdtempSync(path.join(tmpdir(), 'nestjs-git-env-'));
  const decoy = path.join(sandbox, 'decoy');
  const fixture = path.join(sandbox, 'fixture');
  const previous = { dir: process.env.GIT_DIR, tree: process.env.GIT_WORK_TREE };
  try {
    execFileSync('git', ['init', '--quiet', decoy], { env: isolatedGitEnv() });
    execFileSync('git', ['init', '--quiet', fixture], { env: isolatedGitEnv() });
    const configPath = path.join(decoy, '.git', 'config');
    const before = readFileSync(configPath, 'utf8');

    process.env.GIT_DIR = path.join(decoy, '.git');
    process.env.GIT_WORK_TREE = decoy;
    execIsolatedGit(['config', 'user.name', 'Fixture'], fixture);
    execIsolatedGit(['config', 'core.bare', 'true'], fixture);
    const child = spawnIsolated('git', ['config', 'user.email', 'f@example.test'], fixture, {
      encoding: 'utf8',
    });

    assert.equal(child.status, 0, child.stderr);
    assert.equal(readFileSync(configPath, 'utf8'), before);
    const fixtureConfig = readFileSync(path.join(fixture, '.git', 'config'), 'utf8');
    assert.match(fixtureConfig, /name = Fixture/);
    assert.match(fixtureConfig, /email = f@example.test/);
  } finally {
    if (previous.dir === undefined) delete process.env.GIT_DIR;
    else process.env.GIT_DIR = previous.dir;
    if (previous.tree === undefined) delete process.env.GIT_WORK_TREE;
    else process.env.GIT_WORK_TREE = previous.tree;
    rmSync(sandbox, { recursive: true, force: true });
  }
});
