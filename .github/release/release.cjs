const { execFileSync } = require('node:child_process');
const { appendFileSync } = require('node:fs');

const numeric = '(0|[1-9][0-9]*)';
const stablePattern = new RegExp(`^v${numeric}\\.${numeric}\\.${numeric}$`);
const candidatePattern = new RegExp(`^v${numeric}\\.${numeric}\\.${numeric}-rc\\.${numeric}$`);
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const numbers = tag => tag.match(/\d+/g).map(BigInt);
function compare(a, b) {
  const aa = numbers(a), bb = numbers(b);
  for (let i = 0; i < aa.length; i++) {
    if (aa[i] !== bb[i]) return aa[i] > bb[i] ? 1 : -1;
  }
  return 0;
}
function validate(env) {
  if (env.EVENT !== 'push') throw new Error('release workflow requires a push event');
  if (env.REF_TYPE !== 'tag' || !(stablePattern.test(env.REF_NAME) || candidatePattern.test(env.REF_NAME))) {
    throw new Error('release tags are named vX.Y.Z or vX.Y.Z-rc.N');
  }
  if (!/^[0-9a-f]{40}$/.test(env.WORKFLOW_SHA)) throw new Error('workflow-sha must be an immutable commit');
}
function run(env) {
  validate(env);
  if (env.VALIDATE_ONLY === 'true') return;
  const sha = git('rev-parse', `${env.SHA}^{commit}`);
  const tag = env.REF_NAME;
  const isRc = candidatePattern.test(tag);
  if (git('rev-parse', `refs/tags/${tag}^{commit}`) !== sha) throw new Error('tag does not point at the pushed commit');
  try {
    git('merge-base', '--is-ancestor', sha, 'refs/remotes/origin/main');
  } catch {
    throw new Error('tag must point at an ancestor of origin/main');
  }
  const pattern = isRc ? candidatePattern : stablePattern;
  const tags = git('tag', '--list').split('\n').filter(t => pattern.test(t)).sort(compare);
  if (tags.at(-1) !== tag) throw new Error(`expected highest ${isRc ? 'RC' : 'stable'} tag: ${tags.at(-1)}`);
  // Only a 404 means absent: authentication and service failures must not create releases.
  let exists;
  try {
    const response = gh('api', '--include', `repos/${env.GH_REPO}/releases/tags/${tag}`);
    if (!/^HTTP\/\S+ 200\b/m.test(response)) throw new Error('unexpected release lookup response');
    exists = true;
  } catch (error) {
    if (!/^HTTP\/\S+ 404\b/m.test(String(error.stdout))) throw error;
    exists = false;
  }
  if (!exists) {
    const args = ['release', 'create', tag, '--title', tag, '--verify-tag'];
    if (isRc) {
      args.push('--prerelease', '--notes', `Release candidate ${tag} at ${sha}.`);
    } else {
      args.push('--generate-notes');
      // The preceding stable tag is on the same line if that line has any earlier releases.
      const previous = tags.at(-2);
      if (previous) args.push('--notes-start-tag', previous);
    }
    gh(...args);
  }
  appendFileSync(env.GITHUB_OUTPUT, `tag=${tag}\nversion=${tag.slice(1)}\nis_rc=${isRc}\n`);
}

module.exports = { validate, compare };
if (require.main === module) {
  try { run(process.env); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
