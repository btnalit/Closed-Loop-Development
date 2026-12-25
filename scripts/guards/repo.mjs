// scripts/guards/repo.mjs — the few things every guard needs from the checkout it runs in.
//
// Written here. In the source project these four live in scripts/guards/loop-ledger.mjs next to
// the parser of that project's own legacy table, which does not travel; the extracted guards are
// rewritten to import from this file instead (extract.json says so per file).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The root of the checkout: two directories above this file. */
export const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** Whether `d` is a real calendar day written YYYY-MM-DD. */
export const isDay = (d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;

/** The output of `git <args>` in the checkout, or undefined when git refuses. */
export function git(args) {
  try {
    return execFileSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return undefined;
  }
}

/** The text of a file of the checkout. Throws when there is none. */
export const readRepoFile = (rel) => readFileSync(path.join(REPO_ROOT, rel), 'utf8');

/**
 * A path glob as a regular expression over a whole repository path: `**` crosses directories,
 * `*` stays inside one. In the source project this lives in scripts/guards/staging-paths.mjs.
 */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      re += '.*';
      i++;
    } else if (c === '*') re += '[^/]*';
    else re += c.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}
