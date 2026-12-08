import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const html = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
const css = await readFile(new URL('../dist/styles.css', import.meta.url), 'utf8');

test('account tools keep household and council routes while sign-out remains a real POST action', () => {
  const menu = html.match(/<details class="account-menu">([\s\S]*?)<\/details>/)?.[1];
  assert(menu);
  assert.match(menu, /<summary>Account<\/summary>/);
  assert.match(menu, /id="setup-button">My household<\/button>/);
  assert.match(menu, /data-action="secure-details">Council account<\/button>/);
  assert(menu.indexOf('My household') < menu.indexOf('Sign out of Councilo'));
  assert.match(menu, /type="submit" form="borough-logout"/);
  assert.match(html, /<form id="borough-logout" action="\/auth\/logout" method="post" target="_top" hidden>/);
  assert.doesNotMatch(menu, /disabled|aria-disabled/);
});

test('compact header retains accessible names, native menu and large touch controls', () => {
  assert.match(html, /class="brand"[^>]+aria-label="Councilo home"/);
  assert.match(html, /<label for="council-select">Your council<\/label>/);
  assert.match(html, /<select id="council-select">/);
  assert.match(css, /\.topbar-inner\{flex-wrap:nowrap;/);
  assert.match(css, /\.account-menu>summary\{[^}]*min-height:44px/);
  assert.match(css, /\.account-menu \.button\{[^}]*min-height:44px/);
  assert.match(css, /\.case-save-bar\{position:sticky;top:0;[^}]*padding:8px 48px 8px 0/);
});
