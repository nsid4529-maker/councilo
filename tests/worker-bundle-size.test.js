import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, copyFile, cp, readFile, writeFile, symlink, stat, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {
  WORKER_BASELINE_BYTES, WORKER_SIZE_CEILING_BYTES, assertWorkerSize, workerSizeReport
} from '../scripts/build-worker.mjs';
import {ASSET_TYPES} from '../scripts/assets.mjs';

test('fixed UTF-8 ceiling accepts its exact boundary and rejects one byte beyond it', () => {
  assert.equal(WORKER_BASELINE_BYTES, 3_874_999);
  assert.equal(WORKER_SIZE_CEILING_BYTES, 4_262_499);
  assert.equal(assertWorkerSize('x'.repeat(WORKER_SIZE_CEILING_BYTES)), WORKER_SIZE_CEILING_BYTES);
  assert.throws(() => assertWorkerSize('x'.repeat(WORKER_SIZE_CEILING_BYTES + 1)), /exceeds.*regression ceiling/);
  const multibyte = '£'.repeat(Math.floor(WORKER_SIZE_CEILING_BYTES / 2)) + 'x';
  assert(multibyte.length < WORKER_SIZE_CEILING_BYTES);
  assert.equal(assertWorkerSize(multibyte), WORKER_SIZE_CEILING_BYTES);
  assert.throws(() => assertWorkerSize(multibyte + 'x'), /exceeds/);
});

test('asset attribution counts serialized UTF-8 input including escaping and binary metadata', () => {
  const assets = {'/small.js': {body: '£"\n', type: 'text/javascript'},
    '/large.zip': {body: 'A'.repeat(300), type: 'application/zip', binary: true}};
  const worker = JSON.stringify(assets) + '/* runtime */';
  const report = workerSizeReport(worker, assets);
  assert.equal(report.bytes, Buffer.byteLength(worker));
  assert.equal(report.embeddedAssetBytes, Buffer.byteLength(JSON.stringify(assets)));
  assert.equal(report.remainderBytes + report.embeddedAssetBytes, report.bytes);
  assert.equal(report.largestAssets[0].path, '/large.zip');
  assert.equal(report.largestAssets[1].bytes, Buffer.byteLength(JSON.stringify({'/small.js': assets['/small.js']})) - 2);
  const many = Object.fromEntries(Array.from({length: 8}, (_, i) => [`/${i}`, {body: 'x'.repeat(i * 10)}]));
  assert.deepEqual(workerSizeReport('x'.repeat(1000), many).largestAssets.map(x => x.path), ['/7', '/6', '/5', '/4', '/3']);
});

test('CLI builds real source in isolation and an oversized result cannot replace the accepted worker', async t => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const project = await mkdtemp(join(tmpdir(), 'borough-size-'));
  t.after(() => rm(project, {recursive: true, force: true}));
  for (const dir of ['scripts', 'dist', '.openai']) await mkdir(join(project, dir));
  for (const name of ['package.json', 'package-lock.json']) await copyFile(join(root, name), join(project, name));
  assert.equal(spawnSync('git', ['init', '--quiet'], {cwd: project}).status, 0);
  await writeFile(join(project, '.openai/hosting.json'), JSON.stringify({project_id: 'synthetic', r2: 'VAULT_BUCKET', capabilities: ['mcp']}));
  for (const name of ['build-worker.mjs', 'bundle-worker.mjs', 'security-build.mjs',
    'compact-public-asset.mjs', 'assets.mjs', 'generate-extension-origin.mjs'])
    await copyFile(join(root, 'scripts', name), join(project, 'scripts', name));
  for (const dir of ['worker', 'extension']) await cp(join(root, dir), join(project, dir), {recursive: true});
  await symlink(join(root, 'node_modules'), join(project, 'node_modules'), 'dir');
  for (const name of Object.keys(ASSET_TYPES).filter(name => !name.endsWith('.zip'))) {
    await mkdir(join(project, 'dist', name, '..'), {recursive: true});
    await copyFile(join(root, 'dist', name), join(project, 'dist', name));
  }
  const run = (...args) => spawnSync(process.execPath, args, {cwd: project, encoding: 'utf8', timeout: 30000});
  const imported = run('--input-type=module', '-e', "await import('./scripts/build-worker.mjs')");
  assert.equal(imported.status, 0, imported.stderr); assert.equal(imported.stdout, '');
  await assert.rejects(stat(join(project, 'dist/borough-extension.zip')), {code: 'ENOENT'});
  const built = run('scripts/build-worker.mjs');
  assert.equal(built.status, 0, built.stderr);
  assert.match(built.stdout, /Worker built and asset boundary checks passed/);
  assert.match(built.stdout, /not a confirmed hosting limit/);
  const accepted = await readFile(join(project, 'dist/server/index.js'));
  assert.match(built.stdout, new RegExp(`Worker size: ${accepted.byteLength} bytes`));
  assert(accepted.byteLength <= WORKER_SIZE_CEILING_BYTES);
  assert.match(built.stdout, /Embedded asset JSON estimate/);
  assert.match(built.stdout, /vendor\/pdf\.worker\.mjs/);
  const handler = (await import(pathToFileURL(join(project, 'dist/server/index.js')).href)).default;
  const served = join(project, 'served');
  for (const [name, type] of Object.entries(ASSET_TYPES).filter(([name]) => !name.endsWith('.zip'))) {
    const response = await handler.fetch(new Request('https://synthetic.test/' + name), {});
    assert.equal(response.status, 200, name);
    assert.equal(response.headers.get('Content-Type'), type + '; charset=utf-8', name);
    assert.equal(response.headers.get('Cache-Control'), 'no-store', name);
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff', name);
    assert(response.headers.get('Content-Security-Policy').includes("script-src 'self'"), name);
    const body = await response.text(), original = await readFile(join(project, 'dist', name), 'utf8');
    assert.equal(await readFile(join(root, 'dist', name), 'utf8'), original, 'Source stays unchanged: ' + name);
    if (type !== 'text/javascript' || name.startsWith('vendor/')) assert.equal(body, original, name);
    else assert(Buffer.byteLength(body) <= Buffer.byteLength(original), name);
    if (type === 'text/javascript' && !name.startsWith('vendor/')) {
      await mkdir(join(served, name, '..'), {recursive: true});
      await writeFile(join(served, name), body);
    }
  }
  // Load real served modules with their served relative imports, not the readable source copies.
  const costs = await import(pathToFileURL(join(served, 'cost-estimate.js')).href);
  const {COUNCILS} = await import(pathToFileURL(join(served, 'councils.js')).href);
  const {freshState, isValidState} = await import(pathToFileURL(join(served, 'model.js')).href);
  assert(isValidState(freshState(false)));
  assert.equal(costs.estimateCouncilTax({councilId:'newham', taxYear:'2026/27', band:'D', from:'2026-04-01', to:'2027-03-31'},
    COUNCILS.newham, '2026-12-06').amountPence, 194423);
  assert.equal(costs.estimateCouncilTax.name, 'estimateCouncilTax');
  assert.throws(() => costs.estimateCouncilTax({councilId:'newham', taxYear:'2026/27', band:'', from:'2026-04-01', to:'2027-03-31'},
    COUNCILS.newham, '2026-12-06'), /unknown band/);
  await writeFile(join(project, 'scripts/bundle-worker.mjs'),
    `export async function bundleWorker(){return 'x'.repeat(${WORKER_SIZE_CEILING_BYTES + 1});}`);
  const rejected = run('scripts/build-worker.mjs');
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /exceeds.*regression ceiling/);
  assert.deepEqual(await readFile(join(project, 'dist/server/index.js')), accepted);
});
