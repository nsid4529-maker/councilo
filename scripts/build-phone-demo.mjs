import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {ASSET_TYPES} from './assets.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = resolve(process.argv[2] || '/private/tmp/councilo-phone-demo-20261207/dist');
assert(!output.startsWith(resolve(root, 'dist')), 'Never overwrite application source');
await mkdir(resolve(output, '__demo__'), {recursive: true});
const replace = (source, before, after) => {
  assert(source.includes(before), `Demo source changed: ${before}`);
  return source.replace(before, after);
};
// Reuse the exact seed and handlers; replace only Node fixture I/O for a browser build.
await build({entryPoints: [resolve(root, 'scripts/phone-demo-client.mjs')],
  outfile: resolve(output, '__demo__/runtime.js'), bundle: true, platform: 'browser',
  format: 'iife', target: 'es2022', minify: true, plugins: [{name: 'synthetic-browser-fixtures', setup(builder) {
    builder.onLoad({filter: /demo-data\.mjs$/}, async ({path}) => {
      let source = await readFile(path, 'utf8');
      source = replace(source, "import {readFile} from 'node:fs/promises';", "import {demoRequest} from './phone-demo-request.mjs';");
      source = replace(source, 'new Request(new URL(path, origin)', 'demoRequest(new URL(path, origin)');
      source = replace(source, "Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')",
        'btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))');
      const images = {};
      for (const council of ['newham', 'southwark']) images[council] =
        (await readFile(resolve(root, `tests/fixtures/synthetic-autofill-${council}.png`))).toString('base64');
      source = replace(source, 'await readFile(new URL(`../tests/fixtures/synthetic-autofill-${council}.png`, import.meta.url))',
        `(${JSON.stringify(images)})[council]`);
      source = replace(source, "png.toString('base64')", 'png');
      return {contents: source, loader: 'js'};
    });
    builder.onLoad({filter: /synthetic-bucket\.js$/}, async ({path}) => ({contents:
      replace((await readFile(path, 'utf8')).split('export const syntheticEnvironment=')[0],
        'Buffer.byteLength(item.value)', 'new TextEncoder().encode(item.value).length'), loader: 'js'}));
  }}]});
const injection = '<head><meta http-equiv="Content-Security-Policy" content="default-src \'self\'; connect-src \'self\'; ' +
  'script-src \'self\'; style-src \'self\' \'unsafe-inline\'; img-src \'self\' data: blob:; worker-src \'self\' blob:; ' +
  'object-src \'none\'; form-action \'none\'; base-uri \'self\'">' +
  '<link rel="stylesheet" href="/__demo__/style.css"><script src="/__demo__/runtime.js"></script><script src="/__demo__/client.js"></script>';
for (const [file, type] of Object.entries(ASSET_TYPES)) {
  if (type === 'application/zip' || file === 'payment-reminders-sw.js') continue;
  let data = await readFile(resolve(root, 'dist', file));
  if (type === 'text/html') data = data.toString().replace('<head>', injection);
  await mkdir(dirname(resolve(output, file)), {recursive: true});
  await writeFile(resolve(output, file), data);
}
let client = await readFile(resolve(root, 'scripts/demo-client.js'), 'utf8');
client = replace(client, "['http:', 'blob:']", "['http:', 'https:', 'blob:']");
client = client.replaceAll('LOCAL DEMO', 'PRIVATE DEMO').replaceAll('Local demo', 'Private demo')
  .replaceAll('local demo', 'private demo').replaceAll('local tracker', 'private demo tracker')
  .replaceAll('Saves stay in this running demo and disappear when reset or stopped.',
    'Edits stay in this browser tab and reset when you refresh. No records are stored on a server.')
  .replaceAll('saves stay in memory until reset or restart.', 'saves stay in this tab until refresh or reset.');
await writeFile(resolve(output, '__demo__/client.js'), client);
await writeFile(resolve(output, '__demo__/style.css'), await readFile(resolve(root, 'scripts/demo.css')));
await writeFile(resolve(output, '__demo__/sample.pdf'), await readFile(resolve(root, 'tests/fixtures/synthetic-bill.pdf')));
console.log('Built private phone demo: static assets and tab-local synthetic handlers; no server API.');
