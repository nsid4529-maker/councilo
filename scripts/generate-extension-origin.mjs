import {readFile, writeFile} from 'node:fs/promises';
import {APP_ORIGIN} from '../extension/policy.js';

// policy.js is the one editable origin; classic content scripts cannot import it.
export function extensionOriginFiles(origin, manifest, bridge) {
  const url = new URL(origin);
  if (
    url.protocol !== 'https:' ||
    url.origin !== origin ||
    !/^[a-z0-9.-]+$/.test(url.hostname)
  )
    throw new Error(
      'The app origin must be an HTTPS origin without a path or credentials.'
    );
  const generated = structuredClone(manifest);
  const scripts = generated.content_scripts.filter(script =>
    script.js.includes('bridge.js')
  );
  if (scripts.length !== 1 || scripts[0].matches.length !== 1)
    throw new Error('Expected one Borough bridge origin.');
  const previous = scripts[0].matches[0];
  if (
    generated.host_permissions.filter(value => value === previous).length !== 1
  )
    throw new Error('Expected one matching Borough host permission.');
  scripts[0].matches = [origin + '/*'];
  generated.host_permissions = generated.host_permissions.map(value =>
    value === previous ? origin + '/*' : value
  );
  const declaration = /\bconst origin = '[^'\n]+';/g;
  if ([...bridge.matchAll(declaration)].length !== 1)
    throw new Error('Expected one bridge origin declaration.');
  return {
    manifest: generated,
    bridge: bridge.replace(declaration, `const origin = '${origin}';`)
  };
}

export async function generateExtensionOrigin() {
  const manifestPath = new URL('../extension/manifest.json', import.meta.url);
  const bridgePath = new URL('../extension/bridge.js', import.meta.url);
  const [manifest, bridge] = await Promise.all([
    readFile(manifestPath, 'utf8'),
    readFile(bridgePath, 'utf8')
  ]);
  const generated = extensionOriginFiles(
    APP_ORIGIN,
    JSON.parse(manifest),
    bridge
  );
  const nextManifest = JSON.stringify(generated.manifest, null, 2) + '\n';
  if (manifest !== nextManifest) await writeFile(manifestPath, nextManifest);
  if (bridge !== generated.bridge)
    await writeFile(bridgePath, generated.bridge);
}
