import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const shared = await readFile(new URL('../dist/styles.css', import.meta.url), 'utf8');
const local = await readFile(new URL('../dist/free-check.css', import.meta.url), 'utf8');
const tokens = Object.fromEntries([...shared.matchAll(/(--[\w-]+):\s*(#[\da-f]{6})\s*;/gi)].map(match => [match[1], match[2]]));
const color = value => value.replace(/var\((--[\w-]+)\)/g, (_, name) => {
  assert(tokens[name], `Unknown colour token ${name}`); return tokens[name];
});

// Source-level palette checks; the browser acceptance check covers the actual cascade and sizing.
function rule(source, selector) {
  const declarations = [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selectors]) => selectors.split(',').some(value => value.trim() === selector))
    .flatMap(([, , body]) => body.split(';').filter(value => value.includes(':')).map(value => {
      const colon = value.indexOf(':'); return [value.slice(0, colon).trim(), value.slice(colon + 1).trim()];
    }));
  assert(declarations.length, `Missing CSS rule ${selector}`);
  return Object.fromEntries(declarations);
}
function luminance(hex) {
  assert.match(hex, /^#[\da-f]{6}$/i);
  const channels = hex.slice(1).match(/../g).map(value => parseInt(value, 16) / 255)
    .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
  return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
}
function contrast(foreground, background) {
  const values = [luminance(color(foreground)), luminance(color(background))].sort((a, b) => b - a);
  return (values[0] + .05) / (values[1] + .05);
}
const normal = rule(shared, '.button.secondary');
const urgent = rule(local, '.free-check-page #moment-urgent');
const border = rule(local, '.free-check-page .button').border;
const focus = rule(local, '.free-check-page .button:focus-visible');

test('normal, primary and urgent button text meets 4.5:1 in resting and hover states', () => {
  for (const [name, resting, hover] of [
    ['normal', normal, rule(shared, '.button.secondary:hover')],
    ['primary', rule(shared, '.button.primary'), rule(shared, '.button.primary:hover')],
    ['urgent', urgent, rule(local, '.free-check-page #moment-urgent:hover')]
  ]) {
    for (const [state, style] of [['resting', resting], ['hover', {...resting, ...hover}]]) {
      const ratio = contrast(style.color, style.background);
      assert(ratio >= 4.5, `${name} ${state} text contrast ${ratio.toFixed(2)}:1`);
    }
  }
  assert.notEqual(color(urgent.background), color(normal.background), 'Urgent help must remain visually distinct');
});

test('button boundaries and offset focus rings exceed 3:1 against page and card surfaces', () => {
  assert.match(border, /^2px solid /);
  assert.equal(rule(local, '.free-check-page .button:hover').border, border);
  assert.match(focus.outline, /^3px solid /);
  assert.equal(focus['outline-offset'], '3px');
  for (const surrounding of ['var(--bg-cream)', 'var(--bg-white)']) {
    assert(contrast(border.replace(/^2px solid /, ''), surrounding) >= 3);
    assert(contrast(focus.outline.replace(/^3px solid /, ''), surrounding) >= 3);
  }
  assert(!('background' in focus || 'color' in focus), 'Focus must preserve the passing text/background colours');
});

test('existing button targets remain at least 44px and forced colour adjustment stays available', () => {
  for (const [source, selector] of [[shared, '.button'], [shared, '.button.primary'],
    [local, '.resident-options .button'], [local, '.resident-plan-steps .button']]) {
    assert(parseFloat(rule(source, selector)['min-height']) >= 44, selector);
  }
  assert(!/forced-color-adjust\s*:\s*none/i.test(shared + local));
});

test('compact first-screen routes retain readable colours, visible borders and 44px targets', () => {
  for (const selector of ['.resident-tool-row', '.resident-front #moment-options .button', '.free-check-page #resident-language']) {
    const style = rule(local, selector);
    assert(parseFloat(style['min-height']) >= 44, selector);
    assert(contrast(style.color, style.background) >= 4.5, selector);
    assert.match(style.border, /^1px solid /);
    assert(contrast(style.border.replace(/^1px solid /,''),style.background) >= 3, selector);
  }
});
