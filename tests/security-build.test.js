import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, mkdtemp, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {checkDependencies, checkNoSecrets, checkTrackedPaths, checkBuildInputs, checkedExtensionFiles} from '../scripts/security-build.mjs';

test('reviewed pinned dependency tree and vendored PDF runtime pass build security checks', async () => {
  await checkBuildInputs();
});
test('unreviewed packages, versions, registries and missing integrity fail closed', async () => {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url)));
  const lock = JSON.parse(await readFile(new URL('../package-lock.json', import.meta.url)));
  for (const mutate of [
    (m) => {m.dependencies['synthetic-hallucinated-package'] = '1.0.0';},
    (m) => {m.dependencies['pdfjs-dist'] = '^6.5.438';},
    (m,l) => {l.packages['node_modules/pdfjs-dist'].resolved = 'https://attacker.invalid/package.tgz';},
    (m,l) => {delete l.packages['node_modules/pdfjs-dist'].integrity;},
    (m) => {m.optionalDependencies = {'synthetic-package':'1.0.0'};}
  ]) {
    const m=structuredClone(manifest), l=structuredClone(lock); mutate(m,l); assert.throws(()=>checkDependencies(m,l));
  }
});
test('secret-bearing bundles are rejected without echoing the secret', () => {
  const privileged = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from('{"role":"service_role"}').toString('base64url'), 'synthetic'].join('.');
  for (const secret of ['sk-proj-'+'x'.repeat(40), 'sk_live_'+'x'.repeat(24), 'ghp_'+'x'.repeat(36),
    'sb_secret_'+'x'.repeat(24), '-----BEGIN PRIVATE KEY-----', privileged]) {
    assert.throws(()=>checkNoSecrets(`const secret=${JSON.stringify(secret)}`, 'synthetic.js'), error => {
      assert(!error.message.includes(secret)); return /synthetic.js/.test(error.message);
    });
  }
  checkNoSecrets('const key = env.OPENAI_API_KEY; // configured server side', 'worker.js');
});
test('tracked private files are blocked without blocking example configuration', () => {
  checkTrackedPaths(['.env.example','docs/.env.sample','src/key.js']);
  for (const path of ['.env','config/.env.production','id_ed25519','cert/private.key']) assert.throws(()=>checkTrackedPaths([path]));
});
test('every packaged extension file including added modules and README is scanned', async t => {
  const directory = pathToFileURL(await mkdtemp(tmpdir() + '/councilo-extension-') + '/');
  t.after(() => rm(directory, {recursive:true, force:true}));
  await writeFile(new URL('background.js', directory), '// synthetic');
  assert.deepEqual(await checkedExtensionFiles(directory), ['background.js']);
  for (const name of ['added-config.js', 'README.md', 'settings.json']) {
    await writeFile(new URL(name, directory), 'sk-proj-' + 'x'.repeat(40));
    await assert.rejects(checkedExtensionFiles(directory), /Potential secret/);
    await rm(new URL(name, directory));
  }
});
