import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';

// Dependency changes need an explicit review here as well as in the manifest and lockfile.
const approved = {dependencies: {'pdfjs-dist': '6.5.438'}, devDependencies: {esbuild: '0.28.2', 'playwright-core': '1.65.2'}};
export function checkDependencies(manifest, lock) {
  for (const kind of Object.keys(approved)) {
    assert.deepEqual(manifest[kind], approved[kind], `Unreviewed ${kind}; verify the package and version before updating the policy.`);
    assert.deepEqual(lock.packages?.['']?.[kind], approved[kind], 'Manifest and lockfile dependencies differ.');
    for (const [name, version] of Object.entries(approved[kind]))
      assert.equal(lock.packages?.['node_modules/' + name]?.version, version, 'Locked dependency differs from reviewed version.');
  }
  assert(!manifest.optionalDependencies && !manifest.peerDependencies, 'Review additional dependency entry points.');
  for (const [name, entry] of Object.entries(lock.packages || {})) {
    if (!name) continue;
    assert(typeof entry.resolved === 'string' && entry.resolved.startsWith('https://registry.npmjs.org/') &&
      /^sha512-[A-Za-z0-9+/]+={0,2}$/.test(entry.integrity || ''), `Unverified package source or integrity: ${name}`);
  }
}

// High-confidence patterns only; errors never print the credential itself.
const secretPatterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/,
  /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}/,
  /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/,
  /\bsb_secret_[A-Za-z0-9_-]{16,}/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/,
  /\bgithub_pat_[A-Za-z0-9_]{30,}/,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/
];
export function checkNoSecrets(source, path) {
  assert(!secretPatterns.some(pattern => pattern.test(source)), `Potential secret in ${path}; remove it and rotate any real credential.`);
  for (const match of source.matchAll(/\beyJ[A-Za-z0-9_-]+\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+/g)) {
    let claims;
    try {claims = JSON.parse(Buffer.from(match[1], 'base64url').toString('utf8'));} catch {continue;}
    assert(claims.role !== 'service_role', `Privileged database token in ${path}; remove it and rotate any real credential.`);
  }
}
export function checkTrackedPaths(paths) {
  for (const path of paths) {
    const name = path.split('/').at(-1);
    assert(!(/^\.env(?:\.|$)/.test(name) && !/\.(?:example|sample|template)$/.test(name)) &&
      !/^(?:id_rsa|id_ed25519)$/.test(name) && !/\.(?:p12|pfx|key)$/.test(name), `Private file must not be tracked: ${path}`);
  }
}
export async function checkedExtensionFiles(directory) {
  const files = (await readdir(directory, {withFileTypes:true}))
    .filter(entry => entry.isFile() && /\.(?:js|json|md)$/.test(entry.name)).map(entry => entry.name).sort();
  for (const name of files) checkNoSecrets(await readFile(new URL(name, directory), 'utf8'), 'extension/' + name);
  return files;
}
export async function checkBuildInputs() {
  const root = new URL('../', import.meta.url);
  const readJSON = async name => JSON.parse(await readFile(new URL(name, root), 'utf8'));
  checkDependencies(await readJSON('package.json'), await readJSON('package-lock.json'));
  const paths = execFileSync('git', ['ls-files', '-z'], {cwd: root, encoding:'utf8'}).split('\0').filter(Boolean);
  checkTrackedPaths(paths);
  for (const name of ['pdf.mjs', 'pdf.worker.mjs']) {
    const installed = name.replace('.mjs', '.min.mjs');
    assert((await readFile(new URL('dist/vendor/' + name, root))).equals(
      await readFile(new URL('node_modules/pdfjs-dist/build/' + installed, root))), 'Vendored PDF.js differs from the pinned dependency.');
  }
  return checkedExtensionFiles(new URL('extension/', root));
}
