#!/usr/bin/env node
// tools/extract.mjs — the one way a file gets from the source project into this repository.
//
// The source project is where the rules run and are proven; this repository takes copies. A copy
// that somebody edits here by hand, or a source file that moves on while the copy stays, is how
// two repositories end up with two versions of one rule. So the copy is made by this command from
// a manifest (extract.json), and two checks say when it is no longer true:
//
//   extract   node tools/extract.mjs --source <checkout of the source> [--commit <ref>]
//             Reads every `from` of extract.json at that commit of the source (default: its HEAD),
//             applies the file's `rewrites` and writes `to`. A rewrite is a literal `find` that
//             must occur exactly once and its `replace`; one that does not match stops the run,
//             because the source changed where this repository differs from it. Records the
//             source commit in extract.json and, per file, the source blob and the hash of what
//             was written in PROVENANCE.json.
//   --check   Offline (CI of this repository). Every extracted file still hashes to what the last
//             extraction wrote (nobody edited it here), and every file under scripts/ is in
//             PROVENANCE.json: extracted, or written here.
//   --drift   node tools/extract.mjs --drift --source <checkout of the source>
//             Lists the extracted files whose source changed between the recorded commit and the
//             checkout's HEAD, and the rewrites that no longer match there. Exit 1 when there is
//             any: the weekly workflow turns that into an issue.
//
// No dependencies.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const MANIFEST = 'extract.json';
export const PROVENANCE = 'PROVENANCE.json';
/** Directories whose every file must be accounted for in PROVENANCE.json. */
export const TRACKED_DIRS = ['scripts', 'tools'];

export const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const filled = (v) => typeof v === 'string' && v.trim() !== '';
const list = (v) => (Array.isArray(v) ? v : []);

/** How often `find` occurs in `text`, overlaps not counted. */
export function occurrences(text, find) {
  let n = 0;
  for (let at = text.indexOf(find); at >= 0; at = text.indexOf(find, at + find.length)) n++;
  return n;
}

/**
 * `text` after the rewrites, as `{ text, problems }`. Each rewrite's `find` must occur exactly
 * once: zero means the source changed there, more than one means the rewrite is not specific.
 */
export function applyRewrites(text, rewrites) {
  const problems = [];
  let out = text;
  for (const [i, rw] of list(rewrites).entries()) {
    const n = occurrences(out, rw.find);
    if (n !== 1) problems.push(`rewrite ${i + 1} (${JSON.stringify(rw.find.slice(0, 60))}) matches ${n} times, not once`);
    else out = out.replace(rw.find, () => rw.replace);
  }
  return { text: out, problems };
}

/** Problems of the parsed manifest as printable lines. */
export function lintManifest(manifest) {
  const problems = [];
  const need = (ok, message) => ok || problems.push(`${MANIFEST}: ${message}`);
  need(manifest?.schema === 1, '"schema" must be 1');
  need(/^[\w.-]+\/[\w.-]+$/.test(manifest?.source?.repository ?? ''), '"source.repository" must be owner/name');
  need(list(manifest?.files).length > 0, '"files" must not be empty (an empty sample is not a pass)');
  const seen = new Set();
  for (const file of list(manifest?.files)) {
    const where = `file ${JSON.stringify(file?.to)}`;
    for (const key of ['from', 'to']) {
      const p = file?.[key];
      need(filled(p) && /^[\w.-]+(\/[\w.-]+)*$/.test(p) && !p.split('/').includes('..'), `${where}: "${key}" must be a path inside a repository`);
    }
    need(!seen.has(file?.to), `${where}: written twice`);
    seen.add(file?.to);
    for (const [i, rw] of list(file?.rewrites).entries()) {
      need(filled(rw?.find) && typeof rw?.replace === 'string', `${where}, rewrite ${i + 1}: needs a "find" and a "replace"`);
      need(filled(rw?.why), `${where}, rewrite ${i + 1}: say in "why" what makes this repository differ from the source here`);
    }
  }
  return problems;
}

/**
 * What --check finds: `entries` are the files of PROVENANCE.json, `textOf(path)` a file of this
 * repository (undefined when there is none), `tracked` every file under TRACKED_DIRS, `manifest`
 * the parsed extract.json.
 */
export function checkProblems({ entries, manifest, textOf, tracked }) {
  const problems = [];
  const byPath = new Map(list(entries).map((e) => [e.path, e]));
  for (const file of list(manifest?.files)) {
    const entry = byPath.get(file.to);
    const text = textOf(file.to);
    if (entry?.origin !== 'extracted') problems.push(`${file.to}: in ${MANIFEST} but not recorded as extracted in ${PROVENANCE} — run the extraction`);
    else if (text === undefined) problems.push(`${file.to}: recorded as extracted but missing`);
    else if (sha256(text) !== entry.sha256) problems.push(`${file.to}: differs from what the extraction wrote — change the source project or a rewrite in ${MANIFEST}, not the copy`);
    else if (entry.sourceCommit !== manifest.source.commit) problems.push(`${file.to}: extracted at ${entry.sourceCommit}, but ${MANIFEST} says ${manifest.source.commit}`);
  }
  const wanted = new Set(list(manifest?.files).map((f) => f.to));
  for (const entry of list(entries)) {
    if (entry.origin === 'extracted' && !wanted.has(entry.path)) problems.push(`${entry.path}: recorded as extracted but no longer in ${MANIFEST}`);
    if (entry.origin === 'written-here' && textOf(entry.path) === undefined) problems.push(`${entry.path}: recorded as written here but missing`);
  }
  for (const file of tracked) {
    if (!byPath.has(file)) problems.push(`${file}: in no entry of ${PROVENANCE} — say where it comes from`);
  }
  return problems;
}

const readJson = (rel) => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8'));
const writeJson = (rel, value) => writeFileSync(path.join(ROOT, rel), `${JSON.stringify(value, null, 2)}\n`);
const textOf = (rel) => {
  try {
    return readFileSync(path.join(ROOT, rel), 'utf8');
  } catch {
    return undefined;
  }
};
const walk = (rel) =>
  readdirSync(path.join(ROOT, rel), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(`${rel}/${e.name}`) : [`${rel}/${e.name}`],
  );

function sourceGit(source, args) {
  try {
    return execFileSync('git', ['-C', source, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return undefined;
  }
}

function fail(lines) {
  for (const line of lines) console.error(`extract: ${line}`);
  process.exit(1);
}

function main() {
  const args = process.argv.slice(2);
  const value = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
  const manifest = readJson(MANIFEST);
  const provenance = readJson(PROVENANCE);
  const problems = lintManifest(manifest);
  if (problems.length > 0) fail(problems);

  if (args.includes('--check')) {
    const tracked = TRACKED_DIRS.flatMap(walk);
    const found = checkProblems({ entries: provenance.files, manifest, textOf, tracked });
    if (found.length > 0) fail(found);
    console.log(`extract: OK — ${manifest.files.length} files as extracted at ${manifest.source.commit.slice(0, 8)}, ${tracked.length} tracked files all recorded`);
    return;
  }

  const source = value('--source');
  if (!source) fail(['usage: extract.mjs --source <checkout of the source> [--commit <ref>] | --drift --source <checkout> | --check']);
  const commit = sourceGit(source, ['rev-parse', '--verify', '--quiet', `${value('--commit') ?? 'HEAD'}^{commit}`])?.trim();
  if (!commit) fail([`cannot read the commit ${value('--commit') ?? 'HEAD'} of ${source}`]);
  const blobOf = (ref, file) => sourceGit(source, ['rev-parse', '--verify', '--quiet', `${ref}:${file}`])?.trim();

  if (args.includes('--drift')) {
    const from = manifest.source.commit;
    if (blobOf(from, manifest.files[0].from) === undefined) fail([`the checkout does not have the recorded commit ${from} (a shallow clone?)`]);
    const lines = [];
    for (const file of manifest.files) {
      if (blobOf(from, file.from) === blobOf(commit, file.from)) continue;
      const now = sourceGit(source, ['show', `${commit}:${file.from}`]);
      if (now === undefined) lines.push(`${file.from}: gone from the source`);
      else {
        const broken = applyRewrites(now, file.rewrites).problems;
        lines.push(`${file.from}: changed in the source${broken.length > 0 ? `; ${broken.join('; ')}` : ''}`);
      }
    }
    if (lines.length === 0) {
      console.log(`extract: no drift — the ${manifest.files.length} source files are the same at ${commit.slice(0, 8)} as at ${from.slice(0, 8)}`);
      return;
    }
    console.log(`extract: the source moved between ${from.slice(0, 8)} and ${commit.slice(0, 8)}:`);
    for (const line of lines) console.log(`- ${line}`);
    process.exit(1);
  }

  const written = [];
  const broken = [];
  for (const file of manifest.files) {
    const text = sourceGit(source, ['show', `${commit}:${file.from}`]);
    if (text === undefined) {
      broken.push(`${file.from}: not in the source at ${commit.slice(0, 8)}`);
      continue;
    }
    const result = applyRewrites(text, file.rewrites);
    broken.push(...result.problems.map((p) => `${file.from}: ${p}`));
    written.push({ file, text: result.text, blob: blobOf(commit, file.from) });
  }
  if (broken.length > 0) fail(broken);
  for (const { file, text } of written) {
    mkdirSync(path.dirname(path.join(ROOT, file.to)), { recursive: true });
    writeFileSync(path.join(ROOT, file.to), text);
  }
  const extracted = written.map(({ file, text, blob }) => ({
    path: file.to,
    origin: 'extracted',
    from: file.from,
    sourceCommit: commit,
    sourceBlob: blob,
    rewrites: list(file.rewrites).length,
    sha256: sha256(text),
  }));
  provenance.files = [...list(provenance.files).filter((e) => e.origin !== 'extracted'), ...extracted];
  manifest.source.commit = commit;
  writeJson(MANIFEST, manifest);
  writeJson(PROVENANCE, provenance);
  console.log(`extract: wrote ${written.length} files from ${manifest.source.repository} at ${commit.slice(0, 8)}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
