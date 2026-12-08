import {transform} from 'esbuild';

// Only deployment copies change. Vendor bytes, identifiers and syntax optimisations stay untouched.
export async function compactPublicAsset(name, type, body) {
  if (type !== 'text/javascript' || name.startsWith('vendor/')) return body;
  const result = await transform(body, {
    loader: 'js',
    sourcefile: name,
    target: 'esnext',
    charset: 'utf8',
    legalComments: 'inline',
    minifyWhitespace: true,
    minifyIdentifiers: false,
    minifySyntax: false
  });
  return Buffer.byteLength(result.code, 'utf8') < Buffer.byteLength(body, 'utf8')
    ? result.code
    : body;
}
