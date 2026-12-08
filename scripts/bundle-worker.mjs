import {build} from 'esbuild';

// The caller supplies only the explicit public asset allowlist, never a directory scan.
// Resolve real ES modules so formatting, import layout and local identifier names
// cannot change worker behavior or force unrelated modules into a shared scope.
export async function bundleWorker({entryPoint, assets}) {
  const result = await build({
    entryPoints: [entryPoint],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    write: false,
    charset: 'utf8',
    legalComments: 'none',
    minifyWhitespace: true,
    minifyIdentifiers: false,
    minifySyntax: false,
    metafile: true,
    plugins: [
      {
        name: 'borough-public-assets',
        setup(builder) {
          builder.onResolve({filter: /^borough:assets$/}, () => ({
            path: 'public-assets',
            namespace: 'borough-public-assets'
          }));
          builder.onLoad(
            {filter: /.*/, namespace: 'borough-public-assets'},
            () => ({
              contents: `export const ASSETS = ${JSON.stringify(assets)};`,
              loader: 'js'
            })
          );
        }
      }
    ]
  });
  if (result.outputFiles.length !== 1)
    throw new Error('Expected one self-contained worker bundle.');
  if (
    Object.values(result.metafile.outputs).some(output => output.imports.length)
  ) {
    throw new Error(
      'The worker bundle must not depend on external runtime imports.'
    );
  }
  return result.outputFiles[0].text;
}
