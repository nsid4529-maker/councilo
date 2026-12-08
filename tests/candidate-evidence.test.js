import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, readFile, rm, symlink} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import fs from 'node:fs';
import {EventEmitter} from 'node:events';
import {syncBuiltinESMExports} from 'node:module';
import {captureCandidate, runCandidateChecks, verifyCandidateEvidence, verifyCandidateFiles} from '../scripts/candidate-evidence.mjs';

async function fixture(t, duringTest = '') {
  const root = await mkdtemp(join(tmpdir(), 'councilo-candidate-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  for (const directory of ['dist', 'scripts', 'production', 'worker']) await mkdir(join(root, directory));
  await writeFile(join(root, 'dist/app.js'), '// synthetic app\n');
  await writeFile(join(root, 'worker/index.js'), '// synthetic worker\n');
  await writeFile(join(root, 'package.json'), JSON.stringify({private:true, type:'module', scripts:{
    test:'node scripts/check.mjs test', build:'node scripts/check.mjs build', 'test:journeys':'node scripts/check.mjs journeys'
  }}));
  await writeFile(join(root, 'scripts/check.mjs'), `import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
    const kind=process.argv[2];
    if(kind==='test'){${duringTest}}
    if(kind==='build'){mkdirSync('dist/server',{recursive:true});writeFileSync('dist/server/index.js','// built synthetic worker');}
    console.log('synthetic '+kind+' passed');`);
  const git = (...args) => execFileSync('git', args, {cwd:root, stdio:'pipe'});
  git('init', '--quiet'); git('add', '.');
  git('-c', 'user.name=Synthetic', '-c', 'user.email=synthetic@example.invalid', 'commit', '--quiet', '-m', 'synthetic baseline');
  return {root, git};
}
const reviewFor = candidate => ({schemaVersion:1, status:'pass', sourceHash:candidate.sourceHash,
  reviewer:'synthetic-independent-reviewer', implementer:'synthetic-implementer', findings:[],
  summary:'Synthetic independent review confirms the bounded fixture and no unresolved findings.'});

test('fingerprint covers actual dirty/untracked source and workflows while ignoring generated evidence and metadata', async t => {
  const {root, git} = await fixture(t), before = await captureCandidate(root);
  await writeFile(join(root, 'dist/app.js'), '// changed\n');
  assert.notEqual((await captureCandidate(root)).sourceHash, before.sourceHash);
  await writeFile(join(root, 'dist/app.js'), '// synthetic app\n');
  assert.equal((await captureCandidate(root)).sourceHash, before.sourceHash);
  await writeFile(join(root, 'worker/untracked.js'), '// untracked code');
  assert.notEqual((await captureCandidate(root)).sourceHash, before.sourceHash);
  await rm(join(root, 'worker/untracked.js'));
  await writeFile(join(root, 'new-root-module.mjs'), '// new root import');
  assert.notEqual((await captureCandidate(root)).sourceHash, before.sourceHash);
  await rm(join(root, 'new-root-module.mjs'));
  await mkdir(join(root, 'new-source'));
  await writeFile(join(root, 'new-source/helper.js'), '// new folder import');
  assert.notEqual((await captureCandidate(root)).sourceHash, before.sourceHash);
  await rm(join(root, 'new-source'), {recursive:true});
  await mkdir(join(root, 'production/workflows/qa'), {recursive:true});
  await writeFile(join(root, 'production/workflows/qa/SKILL.md'), 'Synthetic workflow');
  assert.notEqual((await captureCandidate(root)).sourceHash, before.sourceHash);
  await rm(join(root, 'production/workflows'), {recursive:true});
  for (const file of ['production/resident-journeys.json','production/regression-memory.json',
    'production/design-context.json','production/coordinator-checks.mjs']) {
    await writeFile(join(root, file), '{}');
    assert.notEqual((await captureCandidate(root)).sourceHash, before.sourceHash, file);
    await rm(join(root, file));
  }
  await mkdir(join(root, 'production/verification'), {recursive:true});
  await mkdir(join(root, 'dist/server'), {recursive:true});
  await writeFile(join(root, 'dist/server/index.js'), '// generated');
  await writeFile(join(root, 'production/verification/result.json'), '{}');
  await writeFile(join(root, 'production/queue.json'), '{}');
  assert.equal((await captureCandidate(root)).sourceHash, before.sourceHash);
  git('add', 'production/queue.json');
  git('-c', 'user.name=Synthetic', '-c', 'user.email=synthetic@example.invalid', 'commit', '--quiet', '-m', 'metadata only');
  const after = await captureCandidate(root);
  assert.notEqual(after.head, before.head);
  assert.equal(after.sourceHash, before.sourceHash);
});

test('symbolic source inputs fail instead of reading outside the candidate tree', async t => {
  const {root} = await fixture(t);
  await symlink(join(root, 'package.json'), join(root, 'dist/linked.js'));
  await assert.rejects(captureCandidate(root), /symbolic link/);
});

test('fixed real commands produce a candidate receipt; logs, artifact and independent review are verified', async t => {
  const {root} = await fixture(t), receipt = await runCandidateChecks(root), candidate = await captureCandidate(root);
  assert.equal(receipt.status, 'pass');
  assert.deepEqual(receipt.checks.map(check => check.name), ['test','build','test:journeys']);
  assert(receipt.checks.every(check => check.status === 'pass' && check.exitCode === 0));
  const review = reviewFor(candidate);
  assert.deepEqual(await verifyCandidateFiles(root, receipt, review), {status:'reviewed-local-only',
    sourceHash:candidate.sourceHash, liveIsolation:'unverified', releaseAuthorised:false});
  const log = join(root, receipt.checks[0].log), original = await readFile(log);
  await writeFile(log, 'replaced log');
  await assert.rejects(verifyCandidateFiles(root, receipt, review), /log was changed/);
  await writeFile(log, original);
  await writeFile(join(root, 'dist/server/index.js'), 'different generated worker');
  await assert.rejects(verifyCandidateFiles(root, receipt, review), /Worker was changed/);
});

test('failed commands retain a failed receipt and cannot be promoted by a passing review', async t => {
  const {root} = await fixture(t, 'process.exit(7);'), receipt = await runCandidateChecks(root);
  assert.equal(receipt.status, 'fail');
  assert.equal(receipt.checks.length, 1);
  assert.equal(receipt.checks[0].exitCode, 7);
  assert.throws(() => verifyCandidateEvidence(receipt.candidate, receipt, reviewFor(receipt.candidate)), /failed/);
  assert.equal(JSON.parse(await readFile(join(root, 'production/verification/current-candidate.json'))).status, 'fail');
});

test('source changes during a check invalidate evidence even if the file is restored', async t => {
  const {root} = await fixture(t, `const path='dist/app.js', previous=readFileSync(path);
    writeFileSync(path,'// changed during check');
    await new Promise(resolve=>setTimeout(resolve,80));writeFileSync(path,previous);`);
  const before = await captureCandidate(root), receipt = await runCandidateChecks(root);
  assert.equal((await captureCandidate(root)).sourceHash, before.sourceHash, 'fixture restores original bytes');
  assert.equal(receipt.status, 'stale');
  assert.equal(receipt.checks.length, 1);
});

test('current source and review mismatches, skipped checks, self-review and release claims fail closed', async t => {
  const {root} = await fixture(t), receipt = await runCandidateChecks(root), current = await captureCandidate(root);
  const review = reviewFor(current);
  for (const mutate of [
    r => {r.status='skipped';}, r => {r.checks.pop();}, r => {r.checks[0].status='skipped';},
    r => {r.checks[0].exitCode=1;}, r => {r.candidate.sourceHash='0'.repeat(64);},
    r => {r.releaseAuthorised=true;}, r => {r.liveIsolation='passed';}, r => {delete r.worker;}
  ]) {
    const copy=structuredClone(receipt);mutate(copy);
    assert.throws(()=>verifyCandidateEvidence(current,copy,review));
  }
  for (const mutate of [
    r => {r.status='skipped';}, r => {r.sourceHash='0'.repeat(64);},
    r => {r.reviewer=r.implementer;}, r => {r.findings=['unresolved issue'];}, r => {r.summary='';}
  ]) {
    const copy=structuredClone(review);mutate(copy);
    assert.throws(()=>verifyCandidateEvidence(current,receipt,copy));
  }
  await writeFile(join(root, 'dist/app.js'), '// new candidate');
  await assert.rejects(verifyCandidateFiles(root,receipt,review), /stale/);
});

test('receipt output cannot overwrite source or escape local verification storage', async t => {
  const {root} = await fixture(t);
  for (const path of ['package.json','../outside.json','production/verification/../../worker/index.js'])
    await assert.rejects(runCandidateChecks(root,path), /verification/);
});

test('verification refuses log and output symlinks that leave the repository', async t => {
  const {root} = await fixture(t), outside = await mkdtemp(join(tmpdir(),'councilo-outside-'));
  t.after(() => rm(outside,{recursive:true,force:true}));
  const receipt = await runCandidateChecks(root), review = reviewFor(receipt.candidate);
  const log = join(root, receipt.checks[0].log), outsideLog = join(outside,'log.txt');
  await writeFile(outsideLog, await readFile(log));
  await rm(log); await symlink(outsideLog,log);
  await assert.rejects(verifyCandidateFiles(root,receipt,review), /outside the repository/);
  await rm(join(root,'production/verification'),{recursive:true});
  await symlink(outside,join(root,'production/verification'));
  await assert.rejects(runCandidateChecks(root), /outside the repository/);
});

test('missing filesystem-event capability is recorded as blocked without pretending source changed', async t => {
  const {root} = await fixture(t);
  const fake = t.mock.method(fs, 'watch', () => {
    const watcher = new EventEmitter(); watcher.close = () => {};
    queueMicrotask(() => watcher.emit('error', Object.assign(new Error('synthetic private path omitted'), {code:'EMFILE'})));
    return watcher;
  });
  syncBuiltinESMExports();
  t.after(() => {fake.mock.restore(); syncBuiltinESMExports();});
  const receipt = await runCandidateChecks(root);
  assert.equal(receipt.status, 'blocked');
  assert.equal(receipt.watchError, 'EMFILE');
  assert.equal(receipt.checks.length, 0);
  assert(!JSON.stringify(receipt).includes('synthetic private path omitted'));
  assert.throws(() => verifyCandidateEvidence(receipt.candidate,receipt,reviewFor(receipt.candidate)), /blocked/);
});
