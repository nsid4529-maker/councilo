import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {tokenizeHTMLJavaScript} from './helpers/html-escape.js';

const root = new URL('../', import.meta.url);
function constantRegexes(file) {
  const source = fs.readFileSync(new URL(file, root), 'utf8'),
    found = [];
  function walk(tokens) {
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i],
        args = tokens[i + 2];
      if (
        token.value === 'new' &&
        tokens[i + 1]?.value === 'RegExp' &&
        args?.type === 'group' &&
        args.open === '(' &&
        args.children.every(
          child =>
            child.type === 'string' ||
            (child.type === 'punct' && ['+', ','].includes(child.value))
        )
      ) {
        found.push(
          vm.runInNewContext('new RegExp' + source.slice(args.start, args.end))
        );
      }
      if (token.type === 'group') walk(token.children);
      if (token.type === 'template')
        for (const expression of token.expressions) walk(expression);
    }
  }
  walk(tokenizeHTMLJavaScript(source));
  return found;
}

test('split constant regexes retain original exact patterns, flags, matches and rejection behavior', () => {
  const examples = [
    {
      file: 'dist/premium-model.js',
      original:
        /(?:^|\n)(Property premium preparation — resident recorded, not an award\n[^\n]*\nNo council submission, payment or liability decision is recorded here\.)(?=\n|$)/g,
      texts: [
        'Property premium preparation — resident recorded, not an award\n{}\nNo council submission, payment or liability decision is recorded here.',
        'prefix\nProperty premium preparation — resident recorded, not an award\n{}\nNo council submission, payment or liability decision is recorded here.\nsuffix',
        'Property premium preparation — resident recorded, not an award\n{}\nWrong conclusion'
      ]
    },
    {
      file: 'extension/newham-reading.js',
      original:
        /^14130:350:\d+:NOTICE_DOWNLOAD_(\d+):::P350_ANO_REFNO,P350_ANO_NOTICE_REF,P350_RETURN_PAGE,APP_RETURN_REQUEST:(\d+),(\d+),400,NOTICE_DOWNLOAD_DUPLICATE$/,
      texts: [
        '14130:350:123:NOTICE_DOWNLOAD_456:::P350_ANO_REFNO,P350_ANO_NOTICE_REF,P350_RETURN_PAGE,APP_RETURN_REQUEST:456,789,400,NOTICE_DOWNLOAD_DUPLICATE',
        '14130:350:abc:NOTICE_DOWNLOAD_456:::P350_ANO_REFNO,P350_ANO_NOTICE_REF,P350_RETURN_PAGE,APP_RETURN_REQUEST:456,789,400,NOTICE_DOWNLOAD_DUPLICATE',
        '14130:350:123:NOTICE_DOWNLOAD_456:::P350_ANO_REFNO,P350_ANO_NOTICE_REF,P350_RETURN_PAGE,APP_RETURN_REQUEST:456,789,400,NOTICE_DOWNLOAD_DUPLICATE-extra'
      ]
    },
    {
      file: 'worker/planner.js',
      original:
        /\b(password|passcode|pin|otp|captcha|credential|secret|token|authentication|bank|iban|bic|swift|sort code|card|cvv|cvc|payment|health|medical|disability|disabled|diagnosis|mental|medication|national insurance|user id|userid|declaration|signature|consent)\b/i,
      texts: [
        'Password',
        'authentication token',
        'national insurance number',
        'USER ID',
        'medical diagnosis',
        'consent declaration',
        'postcode',
        'account reference',
        'pinning a note',
        'banking guidance'
      ]
    },
    {
      file: 'extension/policy.js',
      original:
        /\b(bank|payment|invoice|transaction|receipt|case|claim|application|landlord|report|request|confirmation|acknowledgement|acknowledgment|notice|bill)\b/,
      texts: [
        'old bank account reference',
        'payment reference',
        'acknowledgement number',
        'landlord account',
        'new council tax account number',
        'billing address',
        'banking account'
      ]
    }
  ];
  for (const {file, original, texts} of examples) {
    const matches = constantRegexes(file).filter(
      regex =>
        regex.source === original.source && regex.flags === original.flags
    );
    assert.equal(matches.length, 1, file);
    for (const text of texts) {
      const actual = new RegExp(matches[0].source, matches[0].flags),
        expected = new RegExp(original.source, original.flags);
      const a = actual.exec(text),
        b = expected.exec(text);
      assert.deepEqual(
        a && {captures: [...a], index: a.index},
        b && {captures: [...b], index: b.index},
        file + ' ' + text
      );
      assert.equal(actual.lastIndex, expected.lastIndex);
    }
  }
});

test('application, worker, extension and build source lines stay within 160 characters', () => {
  const violations = [];
  for (const directory of ['dist', 'worker', 'extension', 'scripts']) {
    const folder = new URL(directory + '/', root);
    for (const file of fs
      .readdirSync(folder)
      .filter(name =>
        name.endsWith(directory === 'scripts' ? '.mjs' : '.js')
      )) {
      fs.readFileSync(new URL(file, folder), 'utf8')
        .split('\n')
        .forEach((line, index) => {
          if (line.length > 160)
            violations.push(
              `${directory}/${file}:${index + 1} (${line.length})`
            );
        });
    }
  }
  assert.deepEqual(violations, []);
});
