const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { validate } = require('./release.cjs');

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'release-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, 'caller'), bin = join(root, 'bin');
  mkdirSync(repo); mkdirSync(bin);
  // Git hooks can export paths into the invoking repository.
  const env = { ...process.env };
  for (const key of execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' }).trim().split('\n')) delete env[key];
  const git = (...args) => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init', '-b', 'main');
  git('config', 'user.name', 'Release Test'); git('config', 'user.email', 'release@example.test');
  git('config', 'commit.gpgsign', 'false'); git('config', 'tag.gpgsign', 'false');
  const commit = () => { git('commit', '--allow-empty', '-m', 'Another ordinary commit'); return git('rev-parse', 'HEAD'); };
  commit();
  const calls = join(root, 'calls'), state = join(root, 'releases');
  writeFileSync(state, '[]');
  writeFileSync(join(bin, 'gh'), `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.CALLS, JSON.stringify(args) + '\\n');
const releases = JSON.parse(fs.readFileSync(process.env.RELEASES, 'utf8'));
if (args[0] === 'api') {
  if (process.env.API_FAILURE) { console.log('HTTP/2.0 500 Server Error'); process.exit(1); }
  const tag = args.at(-1).split('/').at(-1);
  if (releases.includes(tag)) { console.log('HTTP/2.0 200 OK\\n{}'); }
  else { console.log('HTTP/2.0 404 Not Found\\n{}'); process.exit(1); }
} else if (args[0] === 'release' && args[1] === 'create') {
  releases.push(args[2]); fs.writeFileSync(process.env.RELEASES, JSON.stringify(releases));
} else { process.exit(2); }
`, { mode: 0o755 });
  const run = (ref, type = 'tag', extra = {}) => {
    const output = join(root, 'output'); writeFileSync(output, ''); writeFileSync(calls, '');
    const result = spawnSync(process.execPath, [join(__dirname, 'release.cjs')], {
      cwd: repo, encoding: 'utf8', env: { ...env, PATH: `${bin}:${process.env.PATH}`,
        EVENT: 'push', REF_NAME: ref, REF_TYPE: type, WORKFLOW_SHA: 'a'.repeat(40),
        GH_REPO: 'example/caller', SHA: git('rev-parse', 'HEAD'), GITHUB_OUTPUT: output,
        CALLS: calls, RELEASES: state, ...extra },
    });
    return { status: result.status, error: result.stderr, output: readFileSync(output, 'utf8'),
      calls: readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) };
  };
  const main = (ref = 'HEAD') => git('update-ref', 'refs/remotes/origin/main', ref);
  return { git, commit, run, main };
}
function ok(result, tag, rc) {
  assert.equal(result.status, 0, result.error);
  assert.equal(result.output, `tag=${tag}\nversion=${tag.slice(1)}\nis_rc=${rc}\n`);
}
const creates = result => result.calls.filter(a => a[0] === 'release');

function rejected(result, reason) {
  assert.notEqual(result.status, 0);
  assert.match(result.error, reason);
  assert.equal(result.output, '');
  assert.deepEqual(result.calls, []);
}

for (const annotated of [false, true]) {
  test(`pushed RC publishes a prerelease once (${annotated ? 'annotated' : 'lightweight'})`, t => {
    const f = fixture(t);
    const tag = 'v1.2.0-rc.10';
    for (const other of ['v1.2.0-rc.9', 'v1.1.9-rc.99', 'v2.0.0', 'v9.0.0-rc.01']) f.git('tag', other);
    const sha = f.commit();
    if (annotated) f.git('tag', '-a', tag, '-m', 'Candidate'); else f.git('tag', tag);
    f.commit(); f.main();
    const publish = () => f.run(tag, 'tag', { SHA: sha });
    const first = publish(); ok(first, tag, true);
    assert.deepEqual(creates(first), [['release', 'create', tag, '--title', tag, '--verify-tag',
      '--prerelease', '--notes', `Release candidate ${tag} at ${sha}.`]]);
    const again = publish(); ok(again, tag, true); assert.deepEqual(creates(again), []);
  });
  test(`stable tag publishes generated notes and reruns reuse release (${annotated ? 'annotated' : 'lightweight'})`, t => {
    const f = fixture(t); f.git('tag', 'v1.2.9'); f.commit();
    if (annotated) f.git('tag', '-a', 'v1.2.10', '-m', 'Stable'); else f.git('tag', 'v1.2.10');
    const tagged = f.git('rev-parse', 'HEAD'); f.commit(); f.main();
    const r = f.run('v1.2.10', 'tag', { SHA: tagged }); ok(r, 'v1.2.10', false);
    assert.deepEqual(creates(r), [['release', 'create', 'v1.2.10', '--title', 'v1.2.10', '--verify-tag', '--generate-notes', '--notes-start-tag', 'v1.2.9']]);
    const again = f.run('v1.2.10', 'tag', { SHA: tagged }); ok(again, 'v1.2.10', false); assert.deepEqual(creates(again), []);
  });
}
test('stable notes fall back to the highest previous stable overall', t => {
  const f = fixture(t); for (const tag of ['v0.9.2', 'v0.10.0', 'v2.0.0-rc.1', 'v9.0.0-invalid']) f.git('tag', tag);
  f.commit(); f.git('tag', 'v1.2.0'); f.main();
  const r = f.run('v1.2.0', 'tag'); ok(r, 'v1.2.0', false);
  assert.equal(creates(r)[0].at(-1), 'v0.10.0');
});
test('first stable release needs no notes start tag', t => {
  const f = fixture(t); f.git('tag', 'v1.2.0'); f.main(); const r = f.run('v1.2.0', 'tag');
  ok(r, 'v1.2.0', false); assert.ok(!creates(r)[0].includes('--notes-start-tag'));
});
for (const tag of ['v1.2.0', 'v1.2.0-rc.9']) {
  test(`${tag} requires origin/main containing the tagged commit`, t => {
    const f = fixture(t);
    const root = f.git('rev-parse', 'HEAD');
    f.commit();
    rejected(f.run(tag), /refs\/tags\//);
    f.git('tag', tag);
    rejected(f.run(tag), /ancestor of origin\/main/);
    f.main(root);
    rejected(f.run(tag), /ancestor of origin\/main/);
    f.main();
    rejected(f.run(tag, 'tag', { SHA: root }), /pushed commit/);
  });
  test(`${tag} must be the highest of its kind across all versions`, t => {
    const f = fixture(t); f.main(); f.git('tag', tag);
    const rc = tag.includes('-rc.');
    f.git('tag', rc ? 'v1.2.0-rc.10' : 'v1.2.10');
    rejected(f.run(tag), /expected highest/);
    f.git('tag', rc ? 'v2.0.0-rc.1' : 'v2.0.0');
    rejected(f.run(rc ? 'v1.2.0-rc.10' : 'v1.2.10'), /expected highest/);
  });
}
test('branch pushes fail before publication', t => {
  const f = fixture(t); f.main();
  rejected(f.run('release/1.2', 'branch'), /release tags/);
});
test('service errors fail without attempting a release mutation', t => {
  const f = fixture(t); f.main(); f.git('tag', 'v1.2.0');
  const r = f.run('v1.2.0', 'tag', { API_FAILURE: 'true' });
  assert.notEqual(r.status, 0); assert.equal(r.output, ''); assert.deepEqual(creates(r), []);
});
test('invalid refs, events and implementation pins are rejected', () => {
  const base = { EVENT: 'push', REF_TYPE: 'tag', REF_NAME: 'v1.2.3', WORKFLOW_SHA: 'a'.repeat(40) };
  for (const extra of [{ REF_TYPE: 'branch' }, { REF_NAME: 'v1.2.3-rc.01' }, { REF_NAME: 'v1.2' },
    { EVENT: 'workflow_dispatch' }, { WORKFLOW_SHA: 'main' }]) assert.throws(() => validate({ ...base, ...extra }));
  validate(base); validate({ ...base, REF_NAME: 'v1.2.3-rc.1' });
});
