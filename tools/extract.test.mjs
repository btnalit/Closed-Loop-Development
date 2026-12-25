// Unit tests for tools/extract.mjs on fixtures (the command itself reads two checkouts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyRewrites, checkProblems, lintManifest, occurrences, sha256 } from './extract.mjs';

const MANIFEST = {
  schema: 1,
  source: { repository: 'owner/source', commit: 'c1' },
  files: [
    { from: 'scripts/a.mjs', to: 'scripts/a.mjs', rewrites: [{ find: "from './big.mjs'", replace: "from './repo.mjs'", why: 'big.mjs does not travel' }] },
    { from: 'scripts/a.test.mjs', to: 'scripts/a.test.mjs' },
  ],
};
const TEXT = { 'scripts/a.mjs': "import x from './repo.mjs';\n", 'scripts/a.test.mjs': 'test();\n', 'scripts/repo.mjs': 'export {};\n' };
const ENTRIES = [
  { path: 'scripts/a.mjs', origin: 'extracted', sourceCommit: 'c1', sha256: sha256(TEXT['scripts/a.mjs']) },
  { path: 'scripts/a.test.mjs', origin: 'extracted', sourceCommit: 'c1', sha256: sha256(TEXT['scripts/a.test.mjs']) },
  { path: 'scripts/repo.mjs', origin: 'written-here' },
];
const check = (change = () => {}) => {
  const state = structuredClone({ entries: ENTRIES, manifest: MANIFEST, text: TEXT });
  change(state);
  return checkProblems({ entries: state.entries, manifest: state.manifest, textOf: (p) => state.text[p], tracked: Object.keys(state.text) });
};
const only = (problems, pattern) => {
  assert.equal(problems.length, 1, problems.join('\n'));
  assert.match(problems[0], pattern);
};

test('a rewrite must match exactly once', () => {
  assert.equal(occurrences('aXbXc', 'X'), 2);
  assert.equal(occurrences('aaa', 'aa'), 1);
  assert.deepEqual(applyRewrites("import x from './big.mjs';", MANIFEST.files[0].rewrites), { text: "import x from './repo.mjs';", problems: [] });
  // The source changed where this repository differs from it: stop, do not write a half-rewritten copy.
  only(applyRewrites("import x from './other.mjs';", MANIFEST.files[0].rewrites).problems, /matches 0 times, not once/);
  only(applyRewrites("from './big.mjs' from './big.mjs'", MANIFEST.files[0].rewrites).problems, /matches 2 times, not once/);
  // A replacement is literal: `$&` is not a pattern.
  assert.equal(applyRewrites('a', [{ find: 'a', replace: '$&$&' }]).text, '$&$&');
  assert.deepEqual(applyRewrites('same', undefined), { text: 'same', problems: [] });
});

test('the manifest says where each file comes from and why it differs', () => {
  assert.deepEqual(lintManifest(MANIFEST), []);
  const broken = (change) => {
    const m = structuredClone(MANIFEST);
    change(m);
    return lintManifest(m);
  };
  only(broken((m) => (m.schema = 2)), /"schema" must be 1/);
  only(broken((m) => (m.source.repository = 'source')), /must be owner\/name/);
  only(broken((m) => (m.files = [])), /an empty sample is not a pass/);
  only(broken((m) => (m.files[1].from = '../secrets')), /"from" must be a path inside a repository/);
  only(broken((m) => (m.files[1].to = 'scripts/a.mjs')), /written twice/);
  only(broken((m) => delete m.files[0].rewrites[0].why), /say in "why"/);
  only(broken((m) => delete m.files[0].rewrites[0].replace), /needs a "find" and a "replace"/);
});

test('the check is green on what the extraction wrote', () => {
  assert.deepEqual(check(), []);
});

test('a copy edited here is red', () => {
  only(check((s) => (s.text['scripts/a.mjs'] += '// a local fix\n')), /scripts\/a\.mjs: differs from what the extraction wrote/);
  only(check((s) => delete s.text['scripts/a.test.mjs']), /scripts\/a\.test\.mjs: recorded as extracted but missing/);
});

test('the records and the manifest name the same files and the same commit', () => {
  only(check((s) => s.manifest.files.push({ from: 'scripts/b.mjs', to: 'scripts/b.mjs' })), /scripts\/b\.mjs: in extract\.json but not recorded as extracted/);
  only(check((s) => s.manifest.files.pop()), /scripts\/a\.test\.mjs: recorded as extracted but no longer in extract\.json/);
  const moved = check((s) => (s.manifest.source.commit = 'c2'));
  assert.equal(moved.length, 2);
  assert.match(moved[0], /extracted at c1, but extract\.json says c2/);
});

test('a file nobody recorded is red', () => {
  only(check((s) => (s.text['scripts/new.mjs'] = 'x')), /scripts\/new\.mjs: in no entry of PROVENANCE\.json/);
  only(check((s) => delete s.text['scripts/repo.mjs']), /scripts\/repo\.mjs: recorded as written here but missing/);
});
