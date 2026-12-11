import { execFileSync, spawnSync } from 'node:child_process';

/**
 * Environment for any process that works on a repository other than the one running the tool
 * (temporary fixtures, generated projects). Git exports GIT_DIR, GIT_WORK_TREE, and GIT_INDEX_FILE
 * to hooks; inherited by a fixture's `git init` or `git config`, they redirect the write into the
 * real repository (observed: core.bare and user.name changed in real repos). Every GIT_* variable
 * is removed so git discovers the repository from the explicit working directory only.
 */
export function isolatedGitEnv(environment = process.env) {
  return Object.fromEntries(
    Object.entries(environment).filter(([name]) => !name.toUpperCase().startsWith('GIT_')),
  );
}

export function isolatedSpawnOptions(cwd, options = {}) {
  if (!cwd) throw new Error('An explicit cwd is required for isolated git operations');
  return { ...options, cwd, env: isolatedGitEnv(options.env) };
}

export function execIsolatedGit(args, cwd, options = {}) {
  return execFileSync('git', args, isolatedSpawnOptions(cwd, options));
}

export function spawnIsolated(command, args, cwd, options = {}) {
  return spawnSync(command, args, isolatedSpawnOptions(cwd, options));
}
