import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundleWorker } from '../scripts/bundle-worker.mjs';

const load = async source => (await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))).default;

test('real module bundling preserves multiline imports and independent same-named local variables', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'borough-bundler-'));
  try {
    await writeFile(join(directory, 'first.js'), "const value = 'first'; export const read = () => value;\n");
    await writeFile(join(directory, 'second.js'), "const value = 'second'; export const read = () => value;\n");
    await writeFile(join(directory, 'entry.js'), `import {\n  read as first,\n} from './first.js';\nimport {\n  read as second,\n} from './second.js';\nimport { ASSETS } from 'borough:assets';\nconst value = 'entry';\nexport default { values: [first(), second(), value], asset: ASSETS['/allowed.txt'] };\n`);
    const source = await bundleWorker({ entryPoint: join(directory, 'entry.js'), assets: { '/allowed.txt': { body: 'Only the explicit asset', type: 'text/plain' } } });
    const result = await load(source);
    assert.deepEqual(result.values, ['first', 'second', 'entry']);
    assert.equal(result.asset.body, 'Only the explicit asset');
    assert(!/^import\s/m.test(source), 'No unresolved runtime imports remain');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('bundled real worker retains static headers, binary assets, methods, private-path boundaries and API routing', async () => {
  const assets = {
    '/free-check.html': { body: '<h1>Councilo free check synthetic fixture</h1>', type: 'text/html; charset=utf-8' },
    '/index.html': { body: '<h1>Councilo synthetic fixture</h1>', type: 'text/html; charset=utf-8' },
    '/borough-extension.zip': { body: Buffer.from([80,75,3,4]).toString('base64'), type: 'application/zip', binary: true },
  };
  const handler = await load(await bundleWorker({ entryPoint: fileURLToPath(new URL('../worker/index.js', import.meta.url)), assets }));
  const request = (path, method='GET') => new Request('https://borough.test'+path, { method });
  const home = await handler.fetch(request('/'), {});
  assert.equal(await home.text(), assets['/free-check.html'].body);
  assert.equal(await (await handler.fetch(request('/index.html'), {})).text(), assets['/index.html'].body);
  assert.equal(home.headers.get('Cache-Control'), 'no-store');
  assert.equal(home.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(home.headers.get('Referrer-Policy'), 'no-referrer');
  assert.equal(home.headers.get('Permissions-Policy'), 'camera=(), microphone=(), geolocation=()');
  assert.equal(home.headers.get('Content-Security-Policy'), "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self' https://chatgpt.com");
  const head = await handler.fetch(request('/', 'HEAD'), {});
  assert.equal(head.status, 200); assert.equal(await head.text(), '');
  assert.equal((await handler.fetch(request('/', 'POST'), {})).status, 405);
  const zip = await handler.fetch(request('/borough-extension.zip'), {});
  assert.equal(zip.headers.get('Content-Type'), 'application/zip');
  assert.deepEqual([...new Uint8Array(await zip.arrayBuffer())], [80,75,3,4]);
  for (const path of ['/.env','/.openai/hosting.json','/worker/index.js','/server/index.js','/__fixture/resident-a','/package-lock.json','/missing.js']) {
    assert.equal((await handler.fetch(request(path), {})).status, 404, path);
  }
  for (const [path, method] of [['/api/workspace','GET'],['/api/documents','GET'],['/api/calls/suggest','POST'],['/api/agent/plan','POST'],['/api/payment-reminders','GET']]) {
    const result = await handler.fetch(request(path,method), {});
    assert.equal(result.status, 401, path);
  }
  assert.equal((await handler.fetch(request('/api/unknown'), {})).status, 404);
});
