import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isBereavementRequest,
  prepareBereavementRequest,
  bereavementRequestCase,
  bereavementChecklist
} from '../dist/bereavement-request.js';
const item = () => ({
  id: 'synthetic-case',
  title: 'Private title not needed',
  status: 'Needs you',
  deadline: '2026-12-08',
  hearingDate: '2026-12-10',
  due: '2026-12-08',
  logs: [{date: '2026-12-01', text: 'Original contact'}],
  notes: 'Keep notes',
  issue: {draft: 'Original'},
  correspondence: {entries: []}
});

test('manual checklist covers both councils, all occupancy and authority choices without deciding outcomes', () => {
  for (const council of ['newham', 'southwark'])
    for (const home of ['unknown', 'occupied', 'empty'])
      for (const authority of ['unknown', 'resident', 'representative', 'helper']) {
        const choices = {home, authority}, before = structuredClone(choices);
        const guide = bereavementChecklist(council, choices, {asOf: '2026-12-06'});
        assert.equal(guide.current, true);
        assert.deepEqual(choices, before);
        assert.match(guide.authority, /authority|authorised/);
        assert.match(guide.documents.join(' '), /will.*grant of probate.*letters of administration/);
        assert.match(guide.documents.join(' '), /not a verified mandatory document list/);
        assert.match(guide.refund.join(' '), /cannot confirm/);
        const allowed = [`www.${council}.gov.uk`, 'www.gov.uk'];
        for (const source of guide.sources) {
          const url = new URL(source.url);
          assert.equal(url.protocol, 'https:');
          assert(allowed.includes(url.hostname));
          assert.equal(url.username + url.password + url.port, '');
        }
        const repeated = bereavementChecklist(council, choices, {asOf: '2026-12-06'});
        guide.refund.push('Must not leak'); guide.sources[0].label = 'Changed clone';
        assert.deepEqual(bereavementChecklist(council, choices, {asOf: '2026-12-06'}), repeated);
      }
});

test('checklist keeps council-specific routes and unverified Newham refund requirements separate', () => {
  const guide = (council, home) => bereavementChecklist(council, {home, authority: 'unknown'}, {asOf: '2026-12-06'});
  assert.match(guide('southwark', 'occupied').notification, /report a death in your household/);
  assert.match(guide('southwark', 'empty').notification, /report a death and an empty property/);
  assert.match(guide('southwark', 'unknown').refund.join(' '), /no will, executor or representative/);
  assert.match(guide('newham', 'occupied').notification, /Tell Us Once/);
  assert.match(guide('newham', 'empty').notification, /does not establish entitlement/);
  assert.match(guide('newham', 'unknown').refund.join(' '), /document list has not been verified/);
  assert.doesNotMatch(guide('newham', 'unknown').refund.join(' '), /Southwark/);
});

test('unreviewed dates hide factual checklist instructions and malformed choices fail closed', () => {
  for (const asOf of ['2026-12-05', '2027-01-06', 'bad', '2026-02-30']) {
    const guide = bereavementChecklist('southwark', undefined, {asOf});
    assert.equal(guide.current, false);
    assert.match(guide.notification, /Source review is due/);
    assert.deepEqual(guide.refund, []);
    assert.deepEqual(guide.documents, []);
  }
  for (const choices of [null, [], {}, {home: 'empty'}, {home: 'empty', authority: 'executor'}, {home: [], authority: 'unknown'}, {home: 'unknown', authority: 'unknown', document: 'private'}])
    assert.throws(() => bereavementChecklist('newham', choices));
  for (const council of ['other', '__proto__', null]) assert.throws(() => bereavementChecklist(council));
});
test('both councils prepare optional minimal requests with exact dates and no outcome claim', () => {
  for (const council of ['newham', 'southwark']) {
    const current = item(),
      before = structuredClone(current);
    const plain = prepareBereavementRequest(current, council);
    assert.equal(isBereavementRequest(plain), true);
    assert.equal(plain.mentionBereavement, false);
    assert.doesNotMatch(
      plain.draft,
      /I am dealing with a bereavement|Private title/
    );
    assert.match(plain.draft, /2026-12-08/);
    assert.match(plain.draft, /2026-12-10/);
    assert.match(plain.draft, /not treating this request as a recovery pause/);
    assert.match(
      prepareBereavementRequest(current, council, {mentionBereavement: true})
        .draft,
      /I am dealing with a bereavement/
    );
    assert.deepEqual(current, before);
  }
});
test('unknown dates stay unknown and unsafe/zero dates never become a deadline', () => {
  assert.match(
    prepareBereavementRequest({id: 'x'}, 'newham').draft,
    /Not recorded/
  );
  for (const value of [0, null, '2026-02-30', 'tomorrow', [], Infinity])
    assert.throws(
      () => prepareBereavementRequest({...item(), deadline: value}, 'newham'),
      /date/
    );
  assert.throws(() => prepareBereavementRequest(item(), 'other'));
  assert.throws(() =>
    prepareBereavementRequest(item(), 'newham', {mentionBereavement: ['yes']})
  );
});
test('strict minimal payload rejects extra private fields, coercion and oversized wording', () => {
  const record = prepareBereavementRequest(item(), 'newham');
  for (const changed of [
    {...record, medicalDetails: 'x'},
    {...record, mentionBereavement: 'false'},
    {...record, version: '1'},
    {...record, draft: ''},
    {...record, draft: 'x'.repeat(4001)},
    {...record, draft: 'bad\0'}
  ])
    assert.equal(isBereavementRequest(changed), false);
  assert.equal(
    isBereavementRequest({
      ...record,
      draft: 'Literal $& <img src=x> resident wording'
    }),
    true
  );
});
test('builder preserves all existing dates, status, logs, notes and drafts; saved preparation can be revised', () => {
  const current = item(),
    before = structuredClone(current),
    record = prepareBereavementRequest(current, 'newham', {
      mentionBereavement: true
    });
  const next = bereavementRequestCase(record, current);
  assert.deepEqual(
    {...next, bereavementRequest: undefined},
    {...before, bereavementRequest: undefined}
  );
  next.logs[0].text = 'Changed clone';
  assert.deepEqual(current, before);
  const revised = bereavementRequestCase(
    {...record, mentionBereavement: false, draft: 'Manual reviewed wording'},
    next
  );
  assert.equal(revised.bereavementRequest.mentionBereavement, false);
  assert.equal(revised.status, current.status);
  assert.throws(() => bereavementRequestCase({...record, draft: ''}, current));
});
