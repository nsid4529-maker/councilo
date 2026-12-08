import {createHash} from 'node:crypto';

// Bounded direct-sink interpolation lint, not a JavaScript evaluator or XSS proof.
// It checks innerHTML/outerHTML assignments, insertAdjacentHTML and named modal
// calls. URL scheme safety, DOM property aliases, arbitrary data flow and markup
// assembled outside those sinks still need separate review. Unknown expressions
// at a checked sink fail closed. Exact helper and caller fingerprints are review
// contracts: never regenerate them merely to silence a changed-source failure.
export function tokenizeHTMLJavaScript(source) {
  let pos = 0;
  function quoted(quote) {
    const start = pos++;
    while (pos < source.length) {
      const c = source[pos++];
      if (c === '\\') {
        pos++;
        continue;
      }
      if (c === quote)
        return {
          type: 'string',
          value: source.slice(start, pos),
          start,
          end: pos
        };
      if (c === '\n' || c === '\r')
        throw new Error(`Unterminated string at ${start}`);
    }
    throw new Error(`Unterminated string at ${start}`);
  }
  function regex() {
    const start = pos++;
    let chars = false;
    while (pos < source.length) {
      const c = source[pos++];
      if (c === '\\') {
        pos++;
        continue;
      }
      if (c === '[') chars = true;
      if (c === ']') chars = false;
      if (c === '/' && !chars) {
        while (/[a-z]/i.test(source[pos] || '') && pos < source.length) pos++;
        return {
          type: 'regex',
          value: source.slice(start, pos),
          start,
          end: pos
        };
      }
      if (c === '\n' || c === '\r') break;
    }
    throw new Error(`Unterminated regular expression at ${start}`);
  }
  function template() {
    const start = pos++,
      parts = [],
      expressions = [];
    let chunk = pos;
    while (pos < source.length) {
      if (source[pos] === '\\') {
        pos += 2;
        continue;
      }
      if (source[pos] === '`') {
        parts.push(source.slice(chunk, pos++));
        return {type: 'template', parts, expressions, start, end: pos};
      }
      if (source[pos] === '$' && source[pos + 1] === '{') {
        parts.push(source.slice(chunk, pos));
        pos += 2;
        expressions.push(code('}'));
        chunk = pos;
      } else pos++;
    }
    throw new Error(`Unterminated template at ${start}`);
  }
  function code(stop = '') {
    const tokens = [];
    while (pos < source.length) {
      const c = source[pos];
      if (/\s/.test(c)) {
        pos++;
        continue;
      }
      if (c === stop) {
        pos++;
        return tokens;
      }
      if (c === '/' && source[pos + 1] === '/') {
        pos += 2;
        while (pos < source.length && !/[\r\n]/.test(source[pos])) pos++;
        continue;
      }
      if (c === '/' && source[pos + 1] === '*') {
        const end = source.indexOf('*/', pos + 2);
        if (end < 0) throw new Error('Unterminated comment');
        pos = end + 2;
        continue;
      }
      if (c === '"' || c === "'") {
        tokens.push(quoted(c));
        continue;
      }
      if (c === '`') {
        const prev = tokens.at(-1),
          token = template();
        // Only normalize cooked formatting where a template cannot be tagged.
        // Unknown expression endings keep exact raw text, including newlines.
        token.rawObservable = Boolean(
          prev &&
          !(
            (prev.type === 'punct' &&
              !['++', '--', '.', '?.'].includes(prev.value)) ||
            (prev.type === 'id' &&
              !['.', '?.'].includes(tokens.at(-2)?.value) &&
              [
                'return',
                'throw',
                'case',
                'typeof',
                'void',
                'delete',
                'in',
                'instanceof'
              ].includes(prev.value))
          )
        );
        tokens.push(token);
        continue;
      }
      if ('([{'.includes(c)) {
        const start = pos++,
          close = {'(': ')', '[': ']', '{': '}'}[c];
        tokens.push({
          type: 'group',
          open: c,
          children: code(close),
          start,
          end: pos
        });
        continue;
      }
      if (')]}'.includes(c)) throw new Error(`Unexpected ${c} at ${pos}`);
      const prev = tokens.at(-1),
        regexStart =
          !prev ||
          (prev.type === 'punct' && !['++', '--'].includes(prev.value)) ||
          (prev.type === 'id' &&
            ['return', 'throw', 'case', 'yield', 'await'].includes(prev.value));
      if (c === '/' && regexStart) {
        tokens.push(regex());
        continue;
      }
      const start = pos;
      let match = source.slice(pos).match(/^[A-Za-z_$][\w$]*/);
      if (match) {
        pos += match[0].length;
        tokens.push({type: 'id', value: match[0], start, end: pos});
        continue;
      }
      match = source
        .slice(pos)
        .match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?n?/);
      if (match) {
        pos += match[0].length;
        tokens.push({type: 'number', value: match[0], start, end: pos});
        continue;
      }
      match = source
        .slice(pos)
        .match(
          /^(?:===|!==|=>|\?\.|\?\?|&&|\|\||==|!=|<=|>=|\+=|-=|\+\+|--|\*\*|\.\.\.)/
        );
      const value = match ? match[0] : c;
      pos += value.length;
      tokens.push({type: 'punct', value, start, end: pos});
    }
    if (stop) throw new Error(`Missing ${stop}`);
    return tokens;
  }
  return code();
}
const decodeString = raw =>
  raw
    .slice(1, -1)
    .replace(
      /\\(?:u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|([\s\S]))/g,
      (_all, wide, unicode, hex, char) =>
        wide || unicode || hex
          ? String.fromCodePoint(parseInt(wide || unicode || hex, 16))
          : ({
              n: '\n',
              r: '\r',
              t: '\t',
              b: '\b',
              f: '\f',
              v: '\v',
              0: '\0',
              '\n': '',
              '\r': ''
            }[char] ?? char)
    );
const canonicalChildren = ts =>
  (ts.at(-1)?.value === ',' && ts.at(-2)?.value !== ','
    ? ts.slice(0, -1)
    : ts
  ).map(canonicalToken);
const removeTemplateContinuations = raw => {
  let result = '';
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '\\' && i + 1 < raw.length) {
      if (raw[i + 1] === '\n') {
        i++;
        continue;
      }
      if (raw[i + 1] === '\r') {
        i += raw[i + 2] === '\n' ? 2 : 1;
        continue;
      }
      result += raw[i] + raw[++i];
    } else result += raw[i];
  }
  return result;
};
const canonicalToken = t =>
  t.type === 'group'
    ? ['group', t.open, canonicalChildren(t.children)]
    : t.type === 'template'
      ? [
          'template',
          t.rawObservable ? t.parts : t.parts.map(removeTemplateContinuations),
          t.expressions.map(e => e.map(canonicalToken))
        ]
      : [t.type, t.type === 'string' ? decodeString(t.value) : t.value];
export const canonicalHTMLCode = tokens =>
  JSON.stringify(tokens.map(canonicalToken));
export const htmlSourceFingerprint = source =>
  createHash('sha256')
    .update(canonicalHTMLCode(tokenizeHTMLJavaScript(source)))
    .digest('hex');
const split = (tokens, value) => {
  const out = [[]];
  for (const t of tokens) {
    if (t.type === 'punct' && t.value === value) out.push([]);
    else out.at(-1).push(t);
  }
  return out;
};
const unwrap = tokens =>
  tokens.length === 1 && tokens[0].type === 'group' && tokens[0].open === '('
    ? unwrap(tokens[0].children)
    : tokens;
const callName = tokens =>
  tokens.length === 2 &&
  tokens[0].type === 'id' &&
  tokens[1].type === 'group' &&
  tokens[1].open === '('
    ? tokens[0].value
    : null;
const staticString = t => t?.type === 'string';
const stringValue = t => (staticString(t) ? decodeString(t.value) : null);

export function htmlDefinitions(source, name) {
  const tokens = tokenizeHTMLJavaScript(source),
    found = [];
  const visit = ts => {
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i];
      if (
        t.value === 'function' &&
        ts[i + 1]?.value === name &&
        ts[i + 2]?.type === 'group' &&
        ts[i + 3]?.type === 'group'
      ) {
        const region = ts.slice(i, i + 4);
        found.push({start: t.start, end: region.at(-1).end, tokens: region});
      }
      if (
        t.type === 'id' &&
        t.value === name &&
        ts[i + 1]?.value === '=' &&
        ts[i - 1]?.value !== '.'
      ) {
        let end = i + 2;
        while (end < ts.length && ![';', ','].includes(ts[end].value)) end++;
        const region = ts.slice(i, end);
        found.push({start: t.start, end: region.at(-1).end, tokens: region});
      }
      if (t.type === 'group') visit(t.children);
      if (t.type === 'template') for (const e of t.expressions) visit(e);
    }
  };
  visit(tokens);
  return found;
}
export function htmlDefinitionFingerprint(source, name) {
  const defs = htmlDefinitions(source, name);
  if (!defs.length) return null;
  return createHash('sha256')
    .update(JSON.stringify(defs.map(d => canonicalHTMLCode(d.tokens))))
    .digest('hex');
}

export function inspectHTMLJavaScript(
  source,
  {
    file = '<fixture>',
    allowlist = {helpers: [], fragments: []},
    sources = {},
    trustedEscapers = ['esc', 'escape', 'escapeHTML'],
    requireEscaperImports = false
  } = {}
) {
  const findings = [],
    seen = new Set();
  let tokens;
  try {
    tokens = tokenizeHTMLJavaScript(source);
  } catch (error) {
    return [{file, line: 1, kind: 'syntax', expression: error.message}];
  }
  const imported = new Set();
  for (let i = 0; i < tokens.length; i++)
    if (
      tokens[i].value === 'import' &&
      tokens[i + 1]?.type === 'group' &&
      tokens[i + 1].open === '{' &&
      tokens[i + 2]?.value === 'from' &&
      stringValue(tokens[i + 3]) === './model.js'
    )
      for (const spec of split(tokens[i + 1].children, ','))
        if (spec[0]?.value === 'escapeHTML')
          imported.add(spec[1]?.value === 'as' ? spec[2]?.value : 'escapeHTML');
  const shadowed = new Set();
  const findShadows = ts => {
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i];
      if (
        t.type === 'id' &&
        ts[i + 1]?.value === '=>' &&
        trustedEscapers.includes(t.value)
      )
        shadowed.add(t.value);
      if (
        t.type === 'group' &&
        t.open === '(' &&
        (ts[i + 1]?.value === '=>' || ts[i - 2]?.value === 'function')
      ) {
        const params = list => {
          for (const param of list) {
            if (param.type === 'id' && trustedEscapers.includes(param.value))
              shadowed.add(param.value);
            if (param.type === 'group') params(param.children);
          }
        };
        params(t.children);
      }
      if (t.type === 'group') findShadows(t.children);
      if (t.type === 'template') t.expressions.forEach(findShadows);
    }
  };
  findShadows(tokens);
  const escapers = trustedEscapers.filter(
    name =>
      (!requireEscaperImports || imported.has(name)) &&
      !shadowed.has(name) &&
      !htmlDefinitions(source, name).length
  );
  const helperEntries = new Map(),
    fragmentEntries = [];
  for (const entry of [
    ...(allowlist.helpers || []),
    ...(allowlist.fragments || [])
  ].filter(e => e.file === file || e.files?.includes(file))) {
    const origin = entry.sourceFile || file,
      body = origin === file ? source : sources[origin],
      definition = entry.definition || entry.name || entry.within;
    if (
      !entry.reason?.trim() ||
      !body ||
      !definition ||
      htmlDefinitionFingerprint(body, definition) !== entry.fingerprint
    ) {
      findings.push({
        file,
        line: 1,
        kind: 'stale-review',
        expression: `Review changed or missing definition ${definition || '?'}; do not blindly update its fingerprint.`
      });
      continue;
    }
    if ((allowlist.helpers || []).includes(entry)) {
      const callers = entry.callersByFile?.[file] || entry.callers || [];
      if (
        !callers.length ||
        callers.some(
          c => htmlDefinitionFingerprint(source, c.name) !== c.fingerprint
        )
      ) {
        findings.push({
          file,
          line: 1,
          kind: 'stale-review',
          expression: `Review changed caller context for ${entry.name}.`
        });
        continue;
      }
      helperEntries.set(entry.name, {
        ...entry,
        regions: callers.flatMap(c => htmlDefinitions(source, c.name))
      });
    } else
      fragmentEntries.push({
        ...entry,
        regions: htmlDefinitions(body, entry.within || definition)
      });
  }
  const helperSafe = (name, args = [], position = -1) => {
    const entry = helperEntries.get(name);
    return (
      !!entry &&
      entry.regions.some(r => position >= r.start && position <= r.end) &&
      (entry.safeArguments || []).every(
        index => !args[index] || isSafe(args[index])
      )
    );
  };
  function mark(ts, kind) {
    const start = ts[0]?.start || 0,
      key = start + ':' + kind;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push({
      file,
      line: source.slice(0, start).split('\n').length,
      kind,
      start,
      end: ts.at(-1)?.end || start,
      expression: source.slice(start, ts.at(-1)?.end || start).trim()
    });
  }
  function staticAttribute(ts) {
    ts = unwrap(ts);
    if (ts.length === 1 && ts[0].type === 'string')
      return /^(?:|open|selected|disabled|checked|hidden|readonly)$/.test(
        stringValue(ts[0])
      );
    const q = ts.findIndex(t => t.value === '?');
    if (q >= 0) {
      let depth = 0;
      for (let i = q + 1; i < ts.length; i++) {
        if (ts[i].value === '?') depth++;
        else if (ts[i].value === ':') {
          if (!depth)
            return (
              staticAttribute(ts.slice(q + 1, i)) &&
              staticAttribute(ts.slice(i + 1))
            );
          depth--;
        }
      }
    }
    return false;
  }
  function unsafeContexts(t) {
    let prefix = '';
    const bad = [];
    for (let i = 0; i < t.expressions.length; i++) {
      prefix += decodeString("'" + t.parts[i] + "'");
      const open = prefix.lastIndexOf('<'),
        close = prefix.lastIndexOf('>'),
        tail = prefix.slice(open);
      if (
        /<(script|style)\b[^>]*>(?:(?!<\/)[\s\S])*$/i.test(prefix) ||
        (open > close &&
          (/<\/?\s*$/.test(tail) ||
            (/^<[A-Za-z][^>]*\s$/.test(tail) &&
              !/["'][^"']*$/.test(tail) &&
              !staticAttribute(t.expressions[i])) ||
            /[\w:-]+\s*=\s*$/.test(tail) ||
            /\b(?:on[\w]+|srcdoc|style)\s*=\s*["'][^"']*$/i.test(tail)))
      )
        bad.push(t.expressions[i]);
      prefix += '#';
    }
    return bad;
  }
  function isSafe(input) {
    const ts = unwrap(input);
    if (!ts.length) return false;
    if (
      fragmentEntries.some(
        e =>
          ts.length === 1 &&
          ts[0].value === e.name &&
          e.regions.some(r => ts[0].start >= r.start && ts[0].end <= r.end)
      )
    )
      return true;
    if (ts.length === 1) {
      const t = ts[0];
      if (
        t.type === 'string' ||
        t.type === 'number' ||
        (t.type === 'id' &&
          ['true', 'false', 'null', 'undefined'].includes(t.value))
      )
        return true;
      if (t.type === 'template')
        return !unsafeContexts(t).length && t.expressions.every(isSafe);
    }
    if (
      ts.length === 3 &&
      ts[0].type === 'group' &&
      ts[0].open === '{' &&
      ts[1].type === 'group' &&
      ts[1].open === '[' &&
      ts[2].type === 'group' &&
      ts[2].open === '(' &&
      !ts[2].children.length
    ) {
      const props = split(ts[0].children, ',').filter(p => p.length);
      return props.every(p => {
        const value =
          p.length === 1
            ? p[0]
            : p.length === 3 && p[1].value === ':'
              ? p[2]
              : null;
        return value?.type === 'id' && helperSafe(value.value, [], ts[0].start);
      });
    }
    const name = callName(ts);
    if (name && escapers.includes(name)) return true;
    if (name && helperSafe(name, split(ts[1].children, ','), ts[0].start))
      return true;
    // Ternary conditions are not emitted; both output branches must be safe.
    const q = ts.findIndex(t => t.type === 'punct' && t.value === '?');
    if (q >= 0) {
      let depth = 0;
      for (let i = q + 1; i < ts.length; i++) {
        if (ts[i].value === '?') depth++;
        else if (ts[i].value === ':') {
          if (depth === 0)
            return isSafe(ts.slice(q + 1, i)) && isSafe(ts.slice(i + 1));
          depth--;
        }
      }
      return false;
    }
    // && may emit a falsey primitive; ||/?? can emit their left operand, so check both.
    for (const op of ['||', '??']) {
      const terms = split(ts, op);
      if (terms.length > 1) return terms.every(isSafe);
    }
    const and = split(ts, '&&');
    if (and.length > 1) return isSafe(and.at(-1));
    const plus = split(ts, '+');
    if (plus.length > 1) return plus.every(isSafe);
    if (
      ts[0]?.value === '!' &&
      !ts.some(t => t.value === ',' || t.value === '=' || t.value === '=>')
    )
      return true;
    // Array mapping is HTML-safe only if the callback output and join separator are safe.
    if (
      ts.at(-3)?.value === '.' &&
      ts.at(-2)?.value === 'join' &&
      ts.at(-1)?.type === 'group'
    ) {
      const args = split(ts.at(-1).children, ',');
      if (args.length !== 1 || !isSafe(args[0])) return false;
      const before = ts.slice(0, -3);
      if (
        before.at(-3)?.value === '.' &&
        before.at(-2)?.value === 'map' &&
        before.at(-1)?.type === 'group'
      )
        return safeCallback(before.at(-1).children);
      if (
        before[0]?.value === 'Array' &&
        before[1]?.value === '.' &&
        before[2]?.value === 'from' &&
        before[3]?.type === 'group' &&
        before.length === 4
      )
        return safeCallback(split(before[3].children, ',')[1] || []);
      if (
        before.length === 1 &&
        before[0].type === 'group' &&
        before[0].open === '['
      )
        return split(before[0].children, ',').every(isSafe);
    }
    return false;
  }
  function safeCallback(ts) {
    if (ts.length === 1 && ts[0].type === 'id')
      return helperSafe(ts[0].value, [], ts[0].start);
    const arrow = ts.findIndex(t => t.value === '=>');
    if (arrow < 0) return false;
    const body = ts.slice(arrow + 1);
    if (body.length === 1 && body[0].type === 'group' && body[0].open === '{') {
      const returns = [];
      const collect = list => {
        for (let i = 0; i < list.length; i++) {
          if (list[i].type === 'group') collect(list[i].children);
          if (list[i].value === 'return') {
            let j = i + 1;
            while (j < list.length && list[j].value !== ';') j++;
            returns.push(list.slice(i + 1, j));
          }
        }
      };
      collect(body[0].children);
      return returns.length > 0 && returns.every(isSafe);
    }
    return isSafe(body);
  }
  function expressionEnd(ts, start) {
    let end = start;
    while (end < ts.length && ![';', ','].includes(ts[end].value)) end++;
    return ts.slice(start, end);
  }
  function reportUnsafe(input, kind = 'unescaped-interpolation') {
    const ts = unwrap(input);
    if (isSafe(ts)) return;
    const reviewedCall = callName(ts),
      entry = helperEntries.get(reviewedCall);
    if (
      entry &&
      (entry.safeArguments || []).some(
        index =>
          ts[1] &&
          split(ts[1].children, ',')[index] &&
          !isSafe(split(ts[1].children, ',')[index])
      )
    ) {
      for (const index of entry.safeArguments || []) {
        const arg = split(ts[1].children, ',')[index];
        if (arg) reportUnsafe(arg);
      }
      return;
    }
    if (ts.length === 1 && ts[0].type === 'template') {
      for (const expression of unsafeContexts(ts[0]))
        mark(expression, 'unsafe-html-context');
      for (const expression of ts[0].expressions) reportUnsafe(expression);
      return;
    }
    const q = ts.findIndex(t => t.value === '?');
    if (q >= 0) {
      let depth = 0;
      for (let i = q + 1; i < ts.length; i++) {
        if (ts[i].value === '?') depth++;
        else if (ts[i].value === ':') {
          if (!depth) {
            reportUnsafe(ts.slice(q + 1, i));
            reportUnsafe(ts.slice(i + 1));
            return;
          }
          depth--;
        }
      }
    }
    // Keep scalar arithmetic/fallback expressions whole: escaping an operand could change + or || semantics.
    const containsTemplate = list =>
      list.some(
        t =>
          t.type === 'template' ||
          (t.type === 'group' && containsTemplate(t.children))
      );
    for (const op of ['||', '??']) {
      const terms = split(ts, op);
      if (terms.length > 1 && containsTemplate(ts)) {
        terms.forEach(term => reportUnsafe(term));
        return;
      }
    }
    const concat = split(ts, '+');
    if (
      concat.length > 1 &&
      concat.some(
        term =>
          containsTemplate(term) ||
          term.some(
            t => t.type === 'string' && /<[A-Za-z!/]/.test(stringValue(t))
          )
      )
    ) {
      concat.forEach(term => reportUnsafe(term));
      return;
    }
    if (
      ts.at(-3)?.value === '.' &&
      ts.at(-2)?.value === 'join' &&
      ts.at(-1)?.type === 'group'
    ) {
      for (const separator of split(ts.at(-1).children, ','))
        if (!isSafe(separator)) reportUnsafe(separator);
      const before = ts.slice(0, -3);
      const cbArgs =
        before.at(-3)?.value === '.' &&
        before.at(-2)?.value === 'map' &&
        before.at(-1)?.type === 'group'
          ? before.at(-1).children
          : before[0]?.value === 'Array' &&
              before[1]?.value === '.' &&
              before[2]?.value === 'from' &&
              before[3]?.type === 'group' &&
              before.length === 4
            ? split(before[3].children, ',')[1] || []
            : null;
      if (cbArgs) {
        const cb = cbArgs,
          arrow = cb.findIndex(t => t.value === '=>');
        if (arrow >= 0) {
          const body = cb.slice(arrow + 1);
          if (
            body.length === 1 &&
            body[0].type === 'group' &&
            body[0].open === '{'
          ) {
            const returns = [];
            const collect = list => {
              for (let i = 0; i < list.length; i++) {
                if (list[i].type === 'group') collect(list[i].children);
                if (list[i].value === 'return')
                  returns.push(expressionEnd(list, i + 1));
              }
            };
            collect(body[0].children);
            if (returns.length) {
              returns.forEach(t => reportUnsafe(t));
              return;
            }
          } else {
            reportUnsafe(body);
            return;
          }
        }
      }
    }
    mark(ts, kind);
  }
  function walk(ts) {
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i];
      if (t.type === 'template') {
        for (const e of t.expressions) walk(e);
      }
      if (t.type === 'group') walk(t.children);
      const property =
        (t.type === 'id' &&
          ['innerHTML', 'outerHTML'].includes(t.value) &&
          ts[i - 1]?.value === '.') ||
        (t.type === 'group' &&
          t.open === '[' &&
          t.children.length === 1 &&
          ['innerHTML', 'outerHTML'].includes(stringValue(t.children[0])));
      if (property && ['=', '+='].includes(ts[i + 1]?.value)) {
        const expression = expressionEnd(ts, i + 2);
        if (!isSafe(expression)) reportUnsafe(expression, 'unsafe-html-sink');
      }
      if (
        ts[i - 1]?.value !== 'function' &&
        t.type === 'id' &&
        ['insertAdjacentHTML', 'modal'].includes(t.value) &&
        ts[i + 1]?.type === 'group' &&
        ts[i + 1].open === '('
      ) {
        const args = split(ts[i + 1].children, ',');
        if (args.length >= 2 && !isSafe(args[1]))
          reportUnsafe(args[1], 'unsafe-html-call');
      }
    }
  }
  walk(tokens);
  return findings;
}
