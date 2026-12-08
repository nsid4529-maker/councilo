import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareServiceComplaint} from '../dist/complaint-draft.js';
import {COUNCILS} from '../dist/councils.js';
import {
  freshCorrespondence,
  appendComplaintEvent,
  recordCorrespondence,
  correctCorrespondence
} from '../dist/correspondence-model.js';
const now = '2026-12-05',
  id = n => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;
const event = (n, patch = {}) => ({
  id: id(n),
  kind: 'sent',
  stage: 'stage-1',
  date: '2026-12-01',
  reference: 'SYNTHETIC-' + n,
  note: 'My original service complaint.',
  relatedId: '',
  promisedDate: '',
  ...patch
});
const add = (c, e, track = 'service') =>
  appendComplaintEvent(
    c,
    {track, recipient: 'Synthetic council complaint team', event: e},
    now
  );
const item = () => ({
  id: 'synthetic-case',
  title: 'Unanswered registration enquiry',
  status: 'Needs you',
  deadline: '2026-12-08',
  logs: [],
  notes: 'Keep all original notes',
  issue: {
    facts: {
      intent: 'follow-up',
      what: 'My registration enquiry has not been answered.',
      reference: 'SYNTHETIC-ENQUIRY'
    },
    draft: 'Keep exact original outgoing draft'
  },
  correspondence: freshCorrespondence()
});
const prepare = (c, options = {}, borough = 'newham') =>
  prepareServiceComplaint(c, borough, {asOf: now, ...options});

test('unsafe, cross-council and missing source URLs fall back only to configured official HTTPS routes', () => {
  for (const borough of ['newham', 'southwark']) {
    const council = COUNCILS[borough],
      original = structuredClone(council);
    try {
      for (const unsafe of [
        'javascript:alert(1)',
        'http://www.' + borough + '.gov.uk/complaints',
        'https://evil.example/complaints',
        'https://www.' + borough + '.gov.uk.evil.example/',
        'https://person@www.' + borough + '.gov.uk/',
        'https://www.' + borough + '.gov.uk:443/',
        'https://www.' + borough + '.gov.uk:8443/',
        'https://www.' +
          (borough === 'newham' ? 'southwark' : 'newham') +
          '.gov.uk/',
        '',
        undefined
      ]) {
        council.guidanceTopics.complaints.url = unsafe;
        assert.equal(
          prepare(item(), {}, borough).source.url,
          original.issueRoutes.complaint
        );
      }
      council.issueRoutes.complaint = 'javascript:alert(1)';
      let result = prepare(item(), {}, borough);
      assert.equal(result.source.url, original.contact);
      assert.match(result.source.label, /contact route/);
      council.contact = 'https://evil.example/';
      council.guidanceTopics.complaints.sources.push({
        url: 'javascript:alert(1)',
        title: 'Unsafe'
      });
      result = prepare(item(), {}, borough);
      assert.equal(result.source.url, '');
      assert.match(result.warnings.join(' '), /No safe council link/);
      assert.equal(
        result.source.sources.some(source => source.title === 'Unsafe'),
        false
      );
    } finally {
      Object.assign(council, original);
    }
  }
});
test('both councils build an initial service complaint without changing any case facts, dates or saved drafts', () => {
  for (const borough of ['newham', 'southwark']) {
    const c = item(),
      before = structuredClone(c),
      result = prepare(c, {outcome: 'Please explain the delay.'}, borough);
    assert.match(result.draft, /registration enquiry has not been answered/);
    assert.match(result.draft, /Please explain the delay/);
    assert.match(result.draft, /not calculated a deadline/);
    assert.match(result.warnings.join(' '), /tribunal appeal/);
    assert.ok(result.source.url.startsWith('https://'));
    assert.equal(result.source.checked, '2026-12-04');
    assert.equal(result.source.current, true);
    assert.deepEqual(c, before);
    assert.equal(result.basisEventId, '');
  }
});
test('stage two binds the actual same-case service request and only its related response', () => {
  const c = item();
  c.correspondence = add(c.correspondence, event(1));
  c.correspondence = add(c.correspondence, event(2));
  c.correspondence = add(
    c.correspondence,
    event(3, {
      kind: 'response',
      relatedId: id(2),
      date: '2026-12-03',
      note: 'Unrelated response detail'
    })
  );
  assert.throws(() => prepare(c, {stage: 'stage-2'}), /Choose the exact/);
  assert.throws(
    () => prepare(c, {stage: 'stage-2', earlierRequestId: id(99)}),
    /not a stage-one/
  );
  const result = prepare(c, {
    stage: 'stage-2',
    earlierRequestId: id(1),
    reason: 'The enquiry remains unanswered.'
  });
  assert.equal(result.basisEventId, id(1));
  assert.match(result.draft, /sent on 2026-12-01; reference SYNTHETIC-1/);
  assert.match(
    result.draft,
    /No response to that specific request is recorded/
  );
  assert.doesNotMatch(result.draft, /Unrelated response detail/);
  assert.deepEqual(
    result.timeline.map(e => e.text),
    [
      'My original service complaint.',
      'My original service complaint.',
      'Unrelated response detail'
    ]
  );
});
test('unrecorded, wrong-stage and other-track events cannot authorize escalation', () => {
  const c = item();
  assert.throws(() => prepare(c, {stage: 'stage-2'}), /Record the actual/);
  c.logs.push({date: '2026-12-01', text: 'I may have complained'});
  assert.throws(() => prepare(c, {stage: 'stage-2'}), /Record the actual/);
  c.correspondence = add(freshCorrespondence(), event(1, {stage: 'stage-2'}));
  assert.throws(() => prepare(c, {stage: 'stage-2'}), /Record the actual/);
  for (const track of ['agent-conduct', 'statutory-challenge']) {
    c.correspondence = add(freshCorrespondence(), event(1), track);
    assert.throws(
      () => prepare(c, {stage: 'stage-2'}),
      /another complaint or appeal track/
    );
  }
});
test('the most recent dated response is used even when recorded out of order, with latest entry breaking equal-date ties', () => {
  const c = item();
  c.correspondence = add(c.correspondence, event(1));
  for (const [n, date, note] of [
    [2, '2026-12-04', 'Most recent dated response'],
    [3, '2026-12-02', 'Older late-entered response'],
    [4, '2026-12-04', 'Later record on same date']
  ])
    c.correspondence = add(
      c.correspondence,
      event(n, {kind: 'response', relatedId: id(1), date, note})
    );
  const r = prepare(c, {stage: 'stage-2'});
  assert.match(r.draft, /Later record on same date/);
  assert.doesNotMatch(
    r.draft,
    /Older late-entered response|Most recent dated response/
  );
  assert.equal(r.timeline.length, 4);
});
test('Southwark optional review reasons retain source conflict and do not invent a mandatory ground or clock', () => {
  const c = item();
  c.correspondence = add(c.correspondence, event(1));
  const result = prepare(c, {stage: 'stage-2'}, 'southwark');
  assert.match(result.draft, /remain dissatisfied/);
  assert.match(result.warnings.join(' '), /reasons/i);
  assert.doesNotMatch(
    result.draft,
    /within \d+|working days|must provide reasons/
  );
});
test('timeline sorts unsorted original records without rewriting them and discloses every omitted draft-summary entry', () => {
  const c = item();
  c.logs = Array.from({length: 500}, (_, n) => ({
    date: n % 2 ? '2026-12-01' : '2026-12-04',
    text: 'Original synthetic note ' + n + ' ' + 'x'.repeat(1500)
  }));
  const before = structuredClone(c),
    result = prepare(c);
  assert.equal(result.timeline.length, 500);
  assert.deepEqual(result.timelineSummary, {
    included: 8,
    omitted: 492,
    total: 500
  });
  assert.match(result.draft, /492 older entries remain/);
  assert.match(result.draft, /does not attach them/);
  assert.ok(result.draft.length < 8000);
  assert.equal(result.timeline[0].date, '2026-12-01');
  assert.equal(result.timeline.at(-1).date, '2026-12-04');
  assert.deepEqual(c, before);
  assert.deepEqual(
    result.timeline.map(e => e.text).sort(),
    c.logs.map(e => e.text).sort()
  );
});
test('reply corrections retain the original text and correction linkage', () => {
  const c = item();
  c.correspondence = recordCorrespondence(
    c.correspondence,
    {
      id: id(1),
      receivedOn: '2026-12-01',
      channel: 'post',
      text: 'Original recorded reply',
      reference: 'FIRST',
      documentId: '',
      outgoingDraft: 'Original draft snapshot'
    },
    now
  );
  c.correspondence = correctCorrespondence(
    c.correspondence,
    id(1),
    {
      id: id(2),
      receivedOn: '2026-12-02',
      channel: 'post',
      text: 'Corrected reply text',
      reference: 'SECOND',
      documentId: ''
    },
    now
  );
  const r = prepare(c);
  assert.equal(r.timeline[0].text, 'Original recorded reply');
  assert.equal(r.timeline[1].text, 'Corrected reply text');
  assert.equal(r.timeline[1].correctsId, 'reply:' + id(1));
  assert.match(r.timeline[1].label, /original retained/);
});
test('actual future/invalid dates and enum coercion fail; a recorded future promised response remains informational', () => {
  const c = item();
  c.logs = [{date: '2026-12-06', text: 'Future contact'}];
  assert.throws(() => prepare(c), /after the preparation date/);
  c.logs = [{date: '2026-02-30', text: 'Impossible contact'}];
  assert.throws(() => prepare(c), /original contact notes/);
  c.logs = [];
  for (const stage of [['stage-1'], {}, 'external'])
    assert.throws(() => prepare(c, {stage}));
  assert.throws(() => prepare(c, {asOf: '2026-02-30'}));
  c.correspondence = add(c.correspondence, event(1));
  c.correspondence = add(
    c.correspondence,
    event(2, {
      kind: 'acknowledged',
      date: '2026-12-03',
      relatedId: id(1),
      promisedDate: '2027-01-09'
    })
  );
  const r = prepare(c, {stage: 'stage-2'});
  assert.match(r.draft, /response date recorded 2027-01-09/);
  assert.equal(c.deadline, '2026-12-08');
  assert.throws(
    () => prepare(c, {asOf: '2026-12-02', stage: 'stage-2'}),
    /after the preparation date/
  );
});
test('challenge and specialist drafts are never silently repurposed, hostile text remains literal text, stale guidance is flagged', () => {
  const c = item();
  c.issue.facts.intent = 'challenge';
  c.refund = {draft: 'Never copy refund draft'};
  c.landlordReport = {draft: 'Never copy landlord draft'};
  assert.throws(() => prepare(c), /Describe the council service problem/);
  const hostile = '<script>synthetic()</script> $& "quote"',
    before = structuredClone(c),
    r = prepare(c, {reason: hostile, asOf: '2027-02-01'});
  assert.ok(r.draft.includes(hostile));
  assert.doesNotMatch(r.draft, /Never copy/);
  assert.equal(r.source.current, false);
  assert.match(r.warnings.join(' '), /source review/);
  assert.deepEqual(c, before);
});
