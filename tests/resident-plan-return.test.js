import test from 'node:test';
import assert from 'node:assert/strict';
import {MOMENTS} from '../dist/resident-moments.js';
import {createPlanCalendar, createPlanMailto, createPlanReturnURL} from '../dist/resident-plan-return.js';

const base = 'https://borough.synthetic.test/free-check.html?name=PRIVATE&ref=123#address=PRIVATE';
const unfold = text => text.replace(/\r\n /g, '');

test('return links contain only allowlisted moment and council, never private answers or incoming URL state', () => {
  for (const {id} of MOMENTS) for (const council of ['newham', 'southwark', '', 'unknown']) {
    const url = new URL(createPlanReturnURL(base, {moment: id, council, date: '2026-12-07', name: 'PRIVATE', steps: ['PRIVATE'], moveDate:'2026-12-08',
      printedDeadline:'2026-12-09', previousCouncil:'newham', oldAddress:'PRIVATE', careKind:'care', chaseStage:'summons', changeKind:'income'}));
    assert.equal(url.origin, 'https://borough.synthetic.test'); assert.equal(url.pathname, '/free-check.html');
    assert.equal(url.searchParams.get('moment'), id); assert.equal(url.hash, '');
    assert.deepEqual([...url.searchParams.keys()], council && council !== 'unknown' ? ['moment', 'council'] : ['moment']);
    assert(!url.href.includes('PRIVATE')); assert(!url.href.includes('2026-12'));
    assert(!url.href.includes('summons') && !url.href.includes('income') && !url.href.includes('previousCouncil'));
  }
  assert.throws(() => createPlanReturnURL('javascript:alert(1)', {moment: 'changed'}));
  assert.throws(() => createPlanReturnURL('https://secret@example.test/', {moment: 'changed'}));
  assert.throws(() => createPlanReturnURL('https://example.test/?' + 'x'.repeat(4096), {moment: 'changed'}));
  assert.throws(() => createPlanReturnURL('https://' + 'a'.repeat(254) + '.test/', {moment: 'changed'}));
  assert.throws(() => createPlanReturnURL(base, {moment: '__proto__'}));
  assert.throws(() => createPlanReturnURL(base, {moment: 'changed', council: 'lambeth'}));
});

test('email-to-self only opens an unsent recipient-free return link, ignoring injected fields and titles', () => {
  const text = createPlanMailto({base, moment: 'cannot-pay', council: 'southwark',
    email: 'private@example.test', title: 'PRIVATE\r\nBcc: victim@example.test', steps: [{title: 'PRIVATE'}]});
  const url = new URL(text);
  assert.equal(url.protocol, 'mailto:'); assert.equal(url.pathname, '');
  assert.deepEqual([...url.searchParams.keys()], ['subject', 'body']);
  const body = url.searchParams.get('body');
  assert.match(body, /reopens the questions/); assert.match(body, /not saved/); assert.match(body, /sent nothing/);
  assert(!body.includes('PRIVATE')); assert(!text.includes('private%40')); assert(!text.includes('Bcc'));
  assert(text.length < 1000); assert(!/[\r\n]/.test(text));
  assert(!/(?<!\r)\n|\r(?!\n)/.test(body));
});

test('calendar uses only the entered all-day date with no inferred deadline, alarm, address or arbitrary title', () => {
  for (const {id} of MOMENTS) {
    const file = createPlanCalendar({moment: id, council: 'newham', date: '2028-02-29',
      title: 'PRIVATE বাংলা\r\nATTENDEE:mailto:victim@example.test', address: 'PRIVATE', helper: true});
    const text = unfold(file);
    assert.match(text, /\r\nDTSTART;VALUE=DATE:20280229\r\n/);
    assert.match(text, /\r\nCLASS:PRIVATE\r\n/); assert.match(text, /No deadline was calculated/);
    assert(text.includes('SUMMARY:Council Tax date to check'));
    assert(!text.includes('বাংলা'));
    assert(!text.includes('ATTENDEE')); assert(!text.includes('VALARM')); assert(!text.includes('DTEND'));
    assert(!text.includes('SUMMARY:PRIVATE')); assert(!text.includes('victim'));
    assert(!/(?<!\r)\n|\r(?!\n)/.test(file));
    for (const line of file.split('\r\n')) assert(Buffer.byteLength(line, 'utf8') <= 75, line);
    assert.equal(text.split('BEGIN:VEVENT').length - 1, 1);
  }
});

test('invalid and missing calendar dates fail instead of generating a guessed date', () => {
  for (const date of [undefined, '', '2026-02-29', '2026-02-30', '2026-13-01', '12/07/2026',
    '2026-12-07T00:00:00Z', '2026-12-07\r\nATTENDEE:x', '0000-01-01', {}, '2026-1-1']) {
    assert.throws(() => createPlanCalendar({moment: 'chased', council: '', date}), /valid date/);
  }
  const one = unfold(createPlanCalendar({moment: 'chased', date: '2026-12-07'}));
  const two = unfold(createPlanCalendar({moment: 'chased', date: '2026-12-07'}));
  assert.notEqual(one.match(/UID:(.*)\r\n/)[1], two.match(/UID:(.*)\r\n/)[1]);
  assert.match(one, /UID:[a-f0-9]{32}@borough\.local\.invalid/);
});
