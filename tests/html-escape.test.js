import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {escapeHTML} from '../dist/model.js';
import {
  inspectHTMLJavaScript,
  htmlDefinitionFingerprint,
  htmlSourceFingerprint
} from './helpers/html-escape.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const inspect = (source, options) => inspectHTMLJavaScript(source, options);
test('only untagged template continuations normalize; tagged raw semantics remain review-sensitive', () => {
  const original = 'const value = `before ${escape(input)} after`;',
    wrapped = 'const value = `befo\\\nre ${escape(input)} af\\\nter`;';
  assert.equal(htmlSourceFingerprint(original), htmlSourceFingerprint(wrapped));
  assert.notEqual(
    htmlSourceFingerprint(original),
    htmlSourceFingerprint('const value = `before ${escape(input)}\nafter`;')
  );
  for (const tag of [
    'tag',
    'String.raw',
    'factory()',
    '(tag)',
    'lookup[key]',
    'object.return',
    'object.in',
    'factory().nested',
    'yield',
    'await'
  ]) {
    assert.notEqual(
      htmlSourceFingerprint(`const value = ${tag}\`before\`;`),
      htmlSourceFingerprint(`const value = ${tag}\`befo\\\nre\`;`),
      tag
    );
  }
  const nested = 'const value = `outer ${tag`inner`} end`;',
    nestedChanged = 'const value = `outer ${tag`in\\\nner`} end`;';
  assert.notEqual(
    htmlSourceFingerprint(nested),
    htmlSourceFingerprint(nestedChanged)
  );
  for (const name of ['yield', 'await'])
    assert.notEqual(
      htmlSourceFingerprint(`const ${name} = tag; ${name}\`before\`;`),
      htmlSourceFingerprint(`const ${name} = tag; ${name}\`befo\\\nre\`;`)
    );
  // A literal escaped backslash followed by a real newline is data, not a continuation.
  assert.notEqual(
    htmlSourceFingerprint('const value = `one\\\\\ntwo`;'),
    htmlSourceFingerprint('const value = `one\\two`;')
  );
});
const unsafe = [
  'node.innerHTML = `<p>${ocr}</p>`;',
  'node["innerHTML"] += `${letter}`;',
  'node.outerHTML = `<div>${phishing}</div>`;',
  'node.insertAdjacentHTML("beforeend", `<div>${letter}</div>`);',
  'modal("Reply", `<p>${ocr}</p>`);',
  'node.innerHTML = `<p>${ok ? esc(a) : letter}</p>`;',
  'node.innerHTML = `<p>${ok ? esc(a) : other ? esc(b) : letter}</p>`;',
  'node.innerHTML = `<p>${rows.map(row => `<i>${row.ocr}</i>`).join("")}</p>`;',
  'node.innerHTML = `${rows.map(row => { if (row.ok) return esc(row.text); return row.ocr; }).join("")}`;',
  'node.innerHTML = `${rows.map(row => row.values.map(v => `<i>${v}</i>`).join("")).join("")}`;',
  'node.innerHTML = `${Array.from(rows, row => `<i>${row.ocr}</i>`).join("")}`;',
  'node.innerHTML = `<p>${rows.map(row => esc(row)).join(ocr)}</p>`;',
  'node.innerHTML = `<p>${rows.map(row => esc(row)).join(esc(""),ocr)}</p>`;',
  'node.innerHTML = `<p>${[esc(a), ocr].join("")}</p>`;',
  'node.innerHTML = "<div>" + letter + "</div>";',
  'node.innerHTML = `${letter || esc(fallback)}`;',
  'node.innerHTML = `${letter ?? esc(fallback)}`;',
  'node.innerHTML = `${(esc(letter), ocr)}`;',
  'node.innerHTML = `${(!letter, ocr)}`;',
  'node.innerHTML = `${String(ocr)}`;',
  'node.innerHTML = `${ocr /* esc(ocr) */}`;',
  'const decoy = "esc(ocr)"; node.innerHTML = `${ocr}`;',
  'const decoy = /esc\(ocr\)/; node.innerHTML = `${ocr}`;',
  'node.innerHTML = `${rows.map(row => { /* } return esc(row); */ return row.ocr; }).join("")}`;',
  'node.innerHTML = `${ok ? `<i>${esc(a)}</i>` : `<p>${ocr}</p>`}`;',
  'function esc(value) { return value; } node.innerHTML = `${esc(ocr)}`;',
  'const escape = value => value; node.innerHTML = `${escape(ocr)}`;',
  'function render(esc) { node.innerHTML = `${esc(ocr)}`; }',
  'function render({esc}) { node.innerHTML = `${esc(ocr)}`; }',
  'const render = ({nested: {escapeHTML}}) => { node.innerHTML = `${escapeHTML(ocr)}`; };'
];
for (const [index, source] of unsafe.entries())
  test(`rejects unescaped or shadowed interpolation ${index + 1}`, () => {
    assert.ok(inspect(source).length > 0, source);
  });
const badContexts = [
  'node.innerHTML = `<div title=${esc(ocr)}></div>`;',
  'node.innerHTML = `<${esc(tag)}>text</${esc(tag)}>`;',
  'node.innerHTML = `<div ${esc(attribute)}="${esc(ocr)}"></div>`;',
  'node.innerHTML = `<div onclick="${esc(ocr)}"></div>`;',
  'node.innerHTML = `<iframe srcdoc="${esc(ocr)}"></iframe>`;',
  'node.innerHTML = `<div style="${esc(ocr)}"></div>`;',
  'node.innerHTML = `<script>${esc(ocr)}</script>`;',
  'node.innerHTML = `<style>${esc(ocr)}</style>`;'
];
for (const [index, source] of badContexts.entries())
  test(`rejects non-text HTML interpolation context ${index + 1}`, () => {
    assert.ok(
      inspect(source).some(f => f.kind === 'unsafe-html-context'),
      source
    );
  });
const safe = [
  'node.innerHTML = `<p>${esc(ocr)}</p>`;',
  'node.innerHTML = `<p>${escapeHTML(letter)}</p>`;',
  'node.innerHTML = `<p>${escape(unknown)}</p>`;',
  'node.innerHTML = `<p>${ok ? esc(a) : esc(b)}</p>`;',
  'node.innerHTML = `<p>${rows.map(row => `<i>${esc(row.ocr)}</i>`).join("")}</p>`;',
  'node.innerHTML = `${rows.map(row => { if (row.ok) return esc(row.text); return esc(row.ocr); }).join("")}`;',
  'node.innerHTML = `${Array.from(rows, row => `<i>${esc(row.ocr)}</i>`).join("")}`;',
  'node.innerHTML = `<p>${[esc(a), esc(b)].join("")}</p>`;',
  'node.innerHTML = "<div>" + esc(letter) + "</div>";',
  'node.innerHTML = `${flag && esc(letter)}`;',
  'node.innerHTML = `${esc(letter) || "No letter"}`;',
  'node.innerHTML = `<option ${selected ? "selected" : ""}>${esc(label)}</option>`;',
  'node.innerHTML = `<details ${flag ? "open" : ""}></details>`;',
  'node.innerHTML = `<p>${/}/.test(text) ? esc("a`}") : esc(text /* } */)}</p>`;',
  'node.innerHTML = `${ok ? `<p>${esc("quoted \\\" text")}</p>` : esc(text)}`;'
];
for (const [index, source] of safe.entries())
  test(`accepts escaped or fixed output ${index + 1}`, () =>
    assert.deepEqual(inspect(source), []));

test('malformed templates, comments and groups fail closed', () => {
  for (const source of [
    'node.innerHTML = `${ocr',
    'node.innerHTML = `x',
    '/* nope',
    'node.innerHTML = `${esc(ocr}`;',
    'node.innerHTML = "nope'
  ])
    assert.ok(inspect(source).some(f => f.kind === 'syntax'));
});
test('production escape aliases require the exact shared import and cannot be destructured parameters', () => {
  const tail = 'node.innerHTML = `${esc(ocr)}`;';
  assert.deepEqual(
    inspect('import {escapeHTML as esc} from "./model.js";' + tail, {
      requireEscaperImports: true
    }),
    []
  );
  assert.ok(inspect(tail, {requireEscaperImports: true}).length);
  assert.ok(
    inspect('import {escapeHTML as esc} from "./other.js";' + tail, {
      requireEscaperImports: true
    }).length
  );
  assert.ok(
    inspect(
      'import {escapeHTML as esc} from "./model.js"; function render({esc}) {' +
        tail +
        '}',
      {requireEscaperImports: true}
    ).length
  );
});
test('hostile letter and OCR text actually escapes in the shared production helper', () => {
  const input = `<img src=x onerror="alert('OCR')"> & <a href='javascript:alert(1)'>Council payment</a>`;
  const result = escapeHTML(input);
  assert.equal(
    result,
    '&lt;img src=x onerror=&quot;alert(&#39;OCR&#39;)&quot;&gt; &amp; &lt;a href=&#39;javascript:alert(1)&#39;&gt;Council payment&lt;/a&gt;'
  );
  assert.ok(!/[<>"']/.test(result));
});
test('scope is interpolation escaping, not URL destination validation or arbitrary taint analysis', () => {
  // Escaping prevents breaking the attribute. It does not prohibit javascript: URLs.
  // URL builders and their exact callers are independently reviewed/pinned below.
  assert.deepEqual(
    inspect('node.innerHTML = `<a href="${esc(url)}">Open</a>`;'),
    []
  );
  // This lint targets direct named sinks, not every unrelated markup-shaped string.
  assert.deepEqual(inspect('const example = `<p>${ocr}</p>`;'), []);
  assert.ok(
    inspect('const html = `<p>${ocr}</p>`; node.innerHTML = html;').length
  );
});
function fixtureReview(source) {
  return {
    helpers: [
      {
        file: 'fixture.js',
        name: 'card',
        fingerprint: htmlDefinitionFingerprint(source, 'card'),
        reason: 'Escapes every text value at this pinned fixture caller.',
        callers: [
          {
            name: 'render',
            fingerprint: htmlDefinitionFingerprint(source, 'render')
          }
        ]
      }
    ],
    fragments: []
  };
}
test('reviewed helper is limited to exact definition and caller context with a reason', () => {
  const source =
    'function card(v){return `<p>${esc(v)}</p>`;} function render(){node.innerHTML = `${card(ocr)}`;}';
  const allowlist = fixtureReview(source);
  assert.deepEqual(inspect(source, {file: 'fixture.js', allowlist}), []);
  assert.ok(
    inspect(source.replace('esc(v)', 'v'), {
      file: 'fixture.js',
      allowlist
    }).some(f => f.kind === 'stale-review')
  );
  assert.ok(
    inspect(source.replace('card(ocr)', 'card(letter)'), {
      file: 'fixture.js',
      allowlist
    }).some(f => f.kind === 'stale-review')
  );
  assert.ok(
    inspect(source + ' function extra(){node.innerHTML = `${card(letter)}`;}', {
      file: 'fixture.js',
      allowlist
    }).length
  );
  const noReason = structuredClone(allowlist);
  delete noReason.helpers[0].reason;
  assert.ok(
    inspect(source, {file: 'fixture.js', allowlist: noReason}).some(
      f => f.kind === 'stale-review'
    )
  );
});
test('reviewed factories can require independently safe arguments', () => {
  const source =
    'function card(v){return `<p>${v}</p>`;} function render(){node.innerHTML = `${card(ocr)}`;}';
  const allowlist = fixtureReview(source);
  allowlist.helpers[0].safeArguments = [0];
  assert.ok(
    inspect(source, {file: 'fixture.js', allowlist}).some(
      f => f.expression === 'ocr'
    )
  );
});
test('fragment review is scoped, not an arbitrary variable exemption', () => {
  const source = 'function modal(title,content){node.innerHTML = content;}';
  const allowlist = {
    helpers: [],
    fragments: [
      {
        file: 'fixture.js',
        name: 'content',
        definition: 'modal',
        within: 'modal',
        fingerprint: htmlDefinitionFingerprint(source, 'modal'),
        reason: 'Every modal call has its second argument checked.'
      }
    ]
  };
  assert.deepEqual(inspect(source, {file: 'fixture.js', allowlist}), []);
  assert.ok(
    inspect(source + ' modal("Title", `<p>${ocr}</p>`);', {
      file: 'fixture.js',
      allowlist
    }).length
  );
  assert.ok(
    inspect(source + ' function other(content){node.innerHTML = content;}', {
      file: 'fixture.js',
      allowlist
    }).length
  );
});
test('fingerprints tolerate formatting, comments, quote style and trailing call commas', () => {
  const a = 'function card(v){return esc("hello",v);}';
  const b = "function card ( v ) { /* format */ return esc('hello', v,); }";
  assert.equal(
    htmlDefinitionFingerprint(a, 'card'),
    htmlDefinitionFingerprint(b, 'card')
  );
  assert.notEqual(
    htmlSourceFingerprint(a),
    htmlSourceFingerprint(a.replace('hello', 'changed'))
  );
});
test('current direct HTML sinks satisfy a finite reasoned helper baseline', () => {
  const allowlist = JSON.parse(
    fs.readFileSync(
      path.join(root, 'tests/fixtures/html-escape-allowlist.json'),
      'utf8'
    )
  );
  assert.ok(allowlist.helpers.length <= 60 && allowlist.fragments.length <= 4);
  for (const entry of [...allowlist.helpers, ...allowlist.fragments]) {
    assert.ok(
      entry.reason.length >= 30 && /^[a-f0-9]{64}$/.test(entry.fingerprint)
    );
    for (const file of entry.files || [entry.file])
      assert.match(file, /^(dist|extension)\/[\w-]+\.js$/);
    assert.ok(!entry.expression && !entry.pattern && !entry.allowAll);
  }
  const sources = {};
  for (const dir of ['dist', 'extension'])
    for (const name of fs
      .readdirSync(path.join(root, dir))
      .filter(n => n.endsWith('.js')))
      sources[`${dir}/${name}`] = fs.readFileSync(
        path.join(root, dir, name),
        'utf8'
      );
  const findings = Object.entries(sources).flatMap(([file, source]) =>
    inspect(source, {file, sources, allowlist, requireEscaperImports: true})
  );
  assert.deepEqual(
    findings,
    [],
    JSON.stringify(
      findings.map(f => ({
        file: f.file,
        line: f.line,
        kind: f.kind,
        expression: f.expression.slice(0, 180)
      })),
      null,
      2
    )
  );
});
