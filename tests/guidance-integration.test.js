import {codeIndex} from './helpers/source-code.js';
import {guidanceStatus, paymentReviewGuidance} from '../dist/guidance-status.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {COUNCILS} from '../dist/councils.js';
import {escapeHTML} from '../dist/model.js';
const source=fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
function render(council){const runtime=vm.createContext({council:()=>council,guidanceStatus,paymentReviewGuidance,today:()=>'2026-12-04',esc:escapeHTML,date:value=>value,link:(url,label)=>`<a href="${escapeHTML(url)}">${escapeHTML(label)}</a>`});vm.runInContext(source.slice(codeIndex(source,'function sourceGuidance('),codeIndex(source,'function guideView(')),runtime);return runtime;}
test('each official route is reachable with its actual capability label',()=>{for(const council of Object.values(COUNCILS)){const html=render(council).councilRouteDirectory();for(const item of council.officialRouteDirectory.items){assert(html.includes(escapeHTML(item.url)));assert(html.includes(escapeHTML(item.note)));}assert(html.includes('Councilo does not submit a request for you'));}});
test('payment support shows source caveats without converting them into charges or a hold',()=>{const html=render(COUNCILS.newham).councilPaymentGuidance();assert(html.includes(escapeHTML(COUNCILS.newham.paymentHelpGuidance.warning)));for(const item of COUNCILS.newham.paymentHelpGuidance.sections)assert(html.includes(escapeHTML(item.body)));assert.equal(render({}).councilPaymentGuidance(),'');assert.equal(render({}).councilRouteDirectory(),'');});

test('closed and unverified support stay informational and visible source conflicts are not hidden',()=>{const south=render(COUNCILS.southwark).sourceGuidance();assert.match(south,/Read the closure notice/);assert.match(south,/Availability unverified/);assert.match(south,/This is not a resident deadline/);assert(!south.includes('>Apply'));const newham=render(COUNCILS.newham).sourceGuidance();assert.match(newham,/<summary>[^<]*Check the amount or rule with your council<\/summary>/);assert.match(newham,/oneSource/i);});
