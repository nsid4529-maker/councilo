import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {watch, createWriteStream} from 'node:fs';
import {readFile, readdir, lstat, mkdir, writeFile, rename, realpath} from 'node:fs/promises';
import {execFileSync, spawn} from 'node:child_process';
import {resolve, relative, dirname, sep} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const trees = ['dist', 'worker', 'extension', 'scripts', 'tests', '.agents/skills', 'production/workflows'];
const files = ['package.json', 'package-lock.json', '.openai/hosting.json',
  'production/resident-journeys.json', 'production/regression-memory.json', 'production/design-context.json'];
export const CANDIDATE_CHECKS = ['test', 'build', 'test:journeys'];
const sha = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const excluded = path => /^dist\/(?:server|\.openai)(?:\/|$)|^dist\/[^/]+\.zip$/.test(path);
const included = path => {
  if (excluded(path) || /^(?:\.git|node_modules|qa|reports|research_notes)(?:\/|$)/.test(path)) return false;
  if (files.includes(path) || /^production\/[^/]+\.mjs$/.test(path) ||
      trees.some(tree => path === tree || path.startsWith(tree + '/'))) return true;
  if (/^production\//.test(path)) return false;
  // Runtime secrets and ordinary prose are not source; known workflow/extension trees above still include their Markdown.
  return !/(?:^|\/)\.env(?:\.|$)|(?:^|\/)\.DS_Store$|\.(?:md|txt)$/.test(path);
};
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export async function captureCandidate(root) {
  root = resolve(root);
  const inputs = [];
  async function collect(path) {
    if (!included(path)) return;
    let stat;
    try {stat = await lstat(resolve(root, path));} catch (error) {if (error.code === 'ENOENT') return; throw error;}
    if (excluded(path + (stat.isDirectory() ? '/' : ''))) return;
    assert(!stat.isSymbolicLink(), `Candidate input must not be a symbolic link: ${path}`);
    if (stat.isDirectory()) {
      for (const name of (await readdir(resolve(root, path))).sort()) await collect(path + '/' + name);
    } else if (stat.isFile()) {
      inputs.push([path, stat.mode & 0o111, digest(await readFile(resolve(root, path)))]);
    }
  }
  for (const path of await readdir(root)) await collect(path);
  inputs.sort((a, b) => a[0].localeCompare(b[0]));
  assert(inputs.some(([path]) => path === 'package.json'), 'Candidate requires package.json.');
  const head = execFileSync('git', ['rev-parse', 'HEAD'], {cwd:root, encoding:'utf8'}).trim();
  assert(/^[a-f0-9]{40}$/.test(head), 'Candidate requires a committed Git baseline.');
  return {head, sourceHash:digest(JSON.stringify(inputs)), fileCount:inputs.length};
}

function watchInputs(root, changed, unavailable) {
  try {
    const watcher = watch(root, {recursive:true}, (_event, name) => {
      const path = name == null ? '' : String(name).split(sep).join('/');
      if (!path || included(path)) changed();
    });
    watcher.on('error', unavailable);
    return () => watcher.close();
  } catch (error) {unavailable(error); return () => {};}
}

async function containedPath(root, path) {
  const base = await realpath(root), actual = await realpath(path);
  assert(actual.startsWith(base + sep), 'Verification path must not resolve outside the repository.');
  return actual;
}

async function runCheck(root, name, logPath) {
  const log = createWriteStream(logPath, {flags:'w', mode:0o600});
  await new Promise((done, fail) => {log.once('open', done); log.once('error', fail);});
  const started = Date.now();
  return new Promise(resolveResult => {
    const child = spawn('npm', ['run', name], {cwd:root, detached:process.platform !== 'win32', stdio:['ignore', log.fd, log.fd]});
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      try {process.platform === 'win32' ? child.kill('SIGKILL') : process.kill(-child.pid, 'SIGKILL');} catch {}
    }, 600000);
    let finished = false;
    const finish = (exitCode, signal) => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      log.end(() => resolveResult({name, status:exitCode === 0 && !timedOut ? 'pass' : 'fail', exitCode,
        signal:signal || null, timedOut, durationMs:Date.now() - started}));
    };
    child.once('error', () => finish(null, 'spawn-error'));
    child.once('close', finish);
  });
}

export async function runCandidateChecks(root, output = 'production/verification/current-candidate.json') {
  root = resolve(root);
  const path = resolve(root, output), rel = relative(root, path).split(sep).join('/');
  assert(rel.startsWith('production/verification/') && !rel.includes('../') && rel.endsWith('.json'),
    'Candidate evidence must stay in production/verification/*.json.');
  await mkdir(dirname(path), {recursive:true});
  await containedPath(root, dirname(path));
  const logDirectory = resolve(dirname(path), 'run-' + randomUUID());
  await mkdir(logDirectory);
  let changed = false, watchError;
  const stopWatching = watchInputs(root, () => {changed = true;}, error => {
    watchError = /^[A-Z0-9_]{1,48}$/.test(error.code || '') ? error.code : 'UNKNOWN';
  });
  try {
    const candidate = await captureCandidate(root);
    const receipt = {schemaVersion:1, kind:'synthetic-local-checks', candidate, startedAt:new Date().toISOString(), checks:[],
      status:'fail', liveIsolation:'unverified', releaseAuthorised:false};
    for (const name of CANDIDATE_CHECKS) {
      if (watchError) break;
      const logName = name.replaceAll(':', '-') + '.log';
      const check = await runCheck(root, name, resolve(logDirectory, logName));
      check.log = relative(root, resolve(logDirectory, logName)).split(sep).join('/');
      check.logSha256 = digest(await readFile(resolve(root, check.log)));
      receipt.checks.push(check);
      if (check.status !== 'pass' || changed || watchError || (await captureCandidate(root)).sourceHash !== candidate.sourceHash) break;
    }
    const current = await captureCandidate(root);
    receipt.status = watchError ? 'blocked' : changed || current.sourceHash !== candidate.sourceHash ? 'stale' :
      receipt.checks.length === CANDIDATE_CHECKS.length && receipt.checks.every(check => check.status === 'pass') ? 'pass' : 'fail';
    if (watchError) receipt.watchError = watchError;
    if (receipt.status === 'pass') {
      try {receipt.worker = {path:'dist/server/index.js', sha256:digest(await readFile(resolve(root, 'dist/server/index.js')))};}
      catch {receipt.status = 'fail'; receipt.artifactError = 'Built Worker artifact is missing or unreadable.';}
    }
    receipt.finishedAt = new Date().toISOString();
    const temporary = path + '.' + randomUUID() + '.tmp';
    await writeFile(temporary, JSON.stringify(receipt, null, 2) + '\n', {mode:0o600, flag:'wx'});
    await rename(temporary, path);
    return receipt;
  } finally {stopWatching();}
}

export function verifyCandidateEvidence(candidate, receipt, review) {
  assert(sha(candidate.sourceHash), 'Invalid current source fingerprint.');
  assert(receipt?.schemaVersion === 1 && receipt.kind === 'synthetic-local-checks' && receipt.status === 'pass',
    'Candidate checks are missing, blocked, failed, skipped or stale.');
  assert.equal(receipt.candidate?.sourceHash, candidate.sourceHash, 'Candidate checks are stale.');
  assert.deepEqual(receipt.checks.map(check => check.name), CANDIDATE_CHECKS, 'All fixed candidate checks are required.');
  assert(receipt.checks.every(check => check.status === 'pass' && check.exitCode === 0 && sha(check.logSha256)),
    'Every check must have a passing process result and log hash.');
  assert(receipt.worker?.path === 'dist/server/index.js' && sha(receipt.worker.sha256), 'Built Worker evidence is required.');
  assert(receipt.liveIsolation === 'unverified' && receipt.releaseAuthorised === false, 'Local evidence cannot authorise release.');
  assert(review?.schemaVersion === 1 && review.status === 'pass' && review.sourceHash === candidate.sourceHash,
    'Independent review is missing, failed, skipped or stale.');
  assert(typeof review.reviewer === 'string' && review.reviewer.trim() && typeof review.implementer === 'string' &&
    review.implementer.trim() && review.reviewer.trim() !== review.implementer.trim(), 'Review must identify an independent reviewer.');
  assert(Array.isArray(review.findings) && review.findings.length === 0, 'Resolve review findings before marking a candidate reviewed.');
  assert(typeof review.summary === 'string' && review.summary.trim(), 'Review must record its evidence and reasoning.');
  return {status:'reviewed-local-only', sourceHash:candidate.sourceHash, liveIsolation:'unverified', releaseAuthorised:false};
}

export async function verifyCandidateFiles(root, receipt, review) {
  const result = verifyCandidateEvidence(await captureCandidate(root), receipt, review);
  for (const check of receipt.checks) {
    const path = resolve(root, check.log || ''), rel = relative(resolve(root), path).split(sep).join('/');
    assert(rel.startsWith('production/verification/') && !rel.includes('../'), 'Check log must remain in local verification storage.');
    assert.equal(digest(await readFile(await containedPath(root, path))), check.logSha256, 'Candidate log was changed or replaced.');
  }
  assert.equal(digest(await readFile(await containedPath(root, resolve(root, receipt.worker.path)))), receipt.worker.sha256,
    'Built Worker was changed or replaced.');
  return result;
}

async function main() {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const [action, ...args] = process.argv.slice(2);
  if (action === 'run' && args.length <= 1) {
    const receipt = await runCandidateChecks(root, args[0]);
    console.log(JSON.stringify({status:receipt.status, candidate:receipt.candidate}));
    if (receipt.status !== 'pass') process.exitCode = 1;
  } else if (action === 'fingerprint' && !args.length) {
    console.log(JSON.stringify(await captureCandidate(root)));
  } else if (action === 'verify' && args.length === 3 && args[1] === '--review') {
    const receipt = JSON.parse(await readFile(resolve(root, args[0]), 'utf8'));
    const review = JSON.parse(await readFile(resolve(root, args[2]), 'utf8'));
    console.log(JSON.stringify(await verifyCandidateFiles(root, receipt, review)));
  } else throw new Error('Use: candidate-evidence.mjs run [receipt.json] | fingerprint | verify receipt.json --review review.json');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch(error => {console.error(error.message); process.exitCode = 1;});
