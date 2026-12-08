import {readFile, mkdir, writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {ASSET_TYPES} from './assets.mjs';
import {bundleWorker} from './bundle-worker.mjs';
import {compactPublicAsset} from './compact-public-asset.mjs';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {generateExtensionOrigin} from './generate-extension-origin.mjs';
import {checkBuildInputs, checkNoSecrets} from './security-build.mjs';

// OpenAI Sites manifest; its official usage/limits page gives no script-size ceiling (checked 2026-12-06).
// https://help.openai.com/en/articles/20001339-creating-and-using-chatgpt-sites
// shortcut: fixed raw UTF-8 baseline +10%; replace only after confirming the actual Sites hosting ceiling.
export const WORKER_BASELINE_BYTES = 3_874_999;
export const WORKER_SIZE_CEILING_BYTES = Math.ceil(WORKER_BASELINE_BYTES * 1.1);
export function assertWorkerSize(worker) {
  const bytes = Buffer.byteLength(worker, 'utf8');
  assert(bytes <= WORKER_SIZE_CEILING_BYTES,
    `Worker bundle ${bytes} bytes exceeds the fixed ${WORKER_SIZE_CEILING_BYTES}-byte regression ceiling; ` +
    'review growth and confirm hosting limits before changing the ceiling.');
  return bytes;
}
export function workerSizeReport(worker, assets) {
  const bytes = Buffer.byteLength(worker, 'utf8');
  const embeddedAssetBytes = Buffer.byteLength(JSON.stringify(assets), 'utf8');
  // Serialized input attribution only: esbuild formatting can change each asset's emitted bytes.
  const largestAssets = Object.entries(assets).map(([path, asset]) => ({
    path, bytes: Buffer.byteLength(JSON.stringify({[path]: asset}), 'utf8') - 2
  })).sort((a, b) => b.bytes - a.bytes || a.path.localeCompare(b.path)).slice(0, 5);
  return {bytes, embeddedAssetBytes, remainderBytes: bytes - embeddedAssetBytes, largestAssets};
}

export async function buildWorker() {
  await generateExtensionOrigin();
  const extensionFiles = await checkBuildInputs();
  execFileSync(
    'python3',
    [
      '-c',
      `import pathlib,zipfile,json,sys
root=pathlib.Path('extension')
with zipfile.ZipFile('dist/borough-extension.zip','w',zipfile.ZIP_DEFLATED) as z:
 for name in json.loads(sys.argv[1]): z.write(root/name,name)
`, JSON.stringify(extensionFiles)
    ],
    {cwd: new URL('../', import.meta.url)}
  );
  const assets = {};
  for (const [name, type] of Object.entries(ASSET_TYPES).filter(
    ([name]) => !name.endsWith('.zip')
  )) {
    const source = await readFile(new URL('../dist/' + name, import.meta.url), 'utf8');
    checkNoSecrets(source, 'dist/' + name);
    assets['/' + name] = {
      body: await compactPublicAsset(name, type, source),
      type: type + '; charset=utf-8'
    };
  }
  assets['/borough-extension.zip'] = {
    body: (
      await readFile(new URL('../dist/borough-extension.zip', import.meta.url))
    ).toString('base64'),
    type: 'application/zip',
    binary: true
  };
  assert(
    assets['/index.html'].body.includes('vault-ui') ||
      assets['/app.js'].body.includes('vault-ui')
  );
  const manifest = JSON.parse(
    await readFile(new URL('../.openai/hosting.json', import.meta.url), 'utf8')
  );
  assert.equal(manifest.r2, 'VAULT_BUCKET');
  assert(!manifest.static);
  assert(manifest.capabilities.includes('mcp'));
  await mkdir(new URL('../dist/server/', import.meta.url), {recursive: true});
  await mkdir(new URL('../dist/.openai/', import.meta.url), {recursive: true});
  const worker = await bundleWorker({
    entryPoint: fileURLToPath(new URL('../worker/index.js', import.meta.url)),
    assets
  });
  const report = workerSizeReport(worker, assets);
  checkNoSecrets(worker, 'worker bundle');
  console.log(`Worker size: ${report.bytes} bytes; regression ceiling: ${WORKER_SIZE_CEILING_BYTES} bytes (not a confirmed hosting limit).`);
  console.log(`Embedded asset JSON estimate: ${report.embeddedAssetBytes} bytes; bundle remainder estimate: ${report.remainderBytes} bytes.`);
  for (const asset of report.largestAssets) console.log(`  ${asset.path}: ${asset.bytes} serialized bytes`);
  assertWorkerSize(worker);
  await writeFile(new URL('../dist/server/index.js', import.meta.url), worker);
  await writeFile(
    new URL('../dist/.openai/hosting.json', import.meta.url),
    JSON.stringify(manifest, null, 2) + '\n'
  );
  const built = await import(
    new URL('../dist/server/index.js?check=' + Date.now(), import.meta.url)
  );
  const response = await built.default.fetch(
    new Request('https://example.test/'),
    {}
  );
  assert.equal(response.status, 200);
  assert((await response.text()).includes('Councilo'));
  assert(
    response.headers
      .get('Content-Security-Policy')
      .includes("media-src 'self' blob:")
  );
  assert(response.headers.get('Permissions-Policy').includes('microphone=()'));
  assert.equal(
    (
      await built.default.fetch(
        new Request('https://example.test/api/calls/suggest', {method: 'POST'}),
        {}
      )
    ).status,
    401
  );
  assert.equal(
    (await built.default.fetch(new Request('https://example.test/.env'), {}))
      .status,
    404
  );
  const zip = await built.default.fetch(
    new Request('https://example.test/borough-extension.zip'),
    {}
  );
  assert.equal(zip.status, 200);
  assert.equal(zip.headers.get('content-type'), 'application/zip');
  assert.equal(
    new TextDecoder().decode((await zip.arrayBuffer()).slice(0, 2)),
    'PK'
  );
  console.log('Worker built and asset boundary checks passed.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await buildWorker();
