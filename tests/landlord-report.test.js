import test from 'node:test';
import assert from 'node:assert/strict';
import {
  freshLandlordReport,
  updateLandlordReport,
  isValidLandlordReport,
  validLandlordReportUpdate,
  landlordReportDraft,
  landlordReportCase
} from '../dist/landlord-report.js';
const day = '2026-12-05';
const facts = council =>
  updateLandlordReport(
    freshLandlordReport(council),
    {
      address: '12 Synthetic Road',
      postcode: 'E1 1AA',
      tenancyStart: '2026-10-01',
      moveInDate: '2026-10-05',
      reportDate: '2026-10-02',
      reportReference: 'SYNTHETIC-REPORT',
      reportSummary: 'A tenancy began; no updated account received.',
      confirmation: 'landlord-said-reported'
    },
    day
  );
const complaint = {
  version: 1,
  track: 'service',
  recipient: 'Council Tax service',
  events: [
    {
      id: '10000000-0000-4000-8000-000000000076',
      kind: 'sent',
      stage: 'stage-1',
      date: '2026-11-03',
      reference: 'SYNTHETIC-COMPLAINT',
      note: 'Original complaint recorded by me',
      relatedId: '',
      promisedDate: ''
    }
  ]
};
test('both councils prepare landlord or tenant chases without guessing liability, receipt or submission', () => {
  for (const council of ['newham', 'southwark'])
    for (const role of ['landlord', 'tenant']) {
      const record = {...facts(council), role},
        draft = landlordReportDraft(record);
      assert.match(draft, /2026-10-01/);
      assert.match(draft, /2026-10-05/);
      assert.match(draft, /SYNTHETIC-REPORT/);
      assert.match(draft, /council receipt has not been confirmed/);
      assert.match(draft, /not treating/);
      assert.equal(record.draft, '');
      assert.equal(
        landlordReportCase({...record, draft}, null, 'synthetic-case', {
          now: day
        }).status,
        'Needs you'
      );
    }
  const unknown = freshLandlordReport('newham');
  unknown.address = 'Synthetic Road';
  assert.match(landlordReportDraft(unknown), /not yet known/);
  assert.match(landlordReportDraft(unknown), /not known/);
});
test('second-stage wording requires an actual earlier same-case service complaint and carries exact report facts', () => {
  const record = {
    ...facts('newham'),
    draftStage: 'review',
    escalationReason: 'The tenancy dates were not addressed.'
  };
  for (const existing of [
    null,
    {correspondence: {complaint: {...complaint, track: 'agent-conduct'}}},
    {correspondence: {complaint: {...complaint, events: []}}}
  ])
    assert.throws(
      () => landlordReportDraft(record, existing),
      /earlier stage-one/
    );
  const existing = {correspondence: {complaint}},
    draft = landlordReportDraft(record, existing);
  for (const detail of [
    '2026-11-03',
    'SYNTHETIC-COMPLAINT',
    'SYNTHETIC-REPORT',
    '2026-10-01',
    '2026-10-05',
    record.escalationReason
  ])
    assert(draft.includes(detail));
  assert.match(draft, /if a review is not yet available/);
  assert.throws(
    () => landlordReportDraft({...record, escalationReason: ''}, existing),
    /explain/
  );
});
test('actual chase appends existing log only, preserves notice/hearing/deadline and original correspondence', () => {
  const record = facts('southwark');
  record.draft = landlordReportDraft(record);
  const original = {
    ...landlordReportCase(record, null, 'synthetic-case', {now: day}),
    status: 'Awaiting council',
    deadline: '2026-12-07',
    hearingDate: '2026-12-09',
    due: '2026-12-07',
    dateKind: 'notice',
    urgent: true,
    notes: 'Original resident evidence $&',
    logs: [{date: '2026-10-01', text: 'Original contact'}],
    correspondence: {
      version: 1,
      nextAction: 'Review original reply',
      checkDate: '2026-12-06',
      entries: []
    }
  };
  const before = structuredClone(original),
    next = landlordReportCase(record, original, original.id, {
      now: day,
      chase: {
        date: '2026-11-01',
        reference: 'SYNTHETIC-CHASE',
        note: 'Asked for an update.'
      }
    });
  assert.deepEqual(original, before);
  assert.deepEqual(next.logs[0], before.logs[0]);
  assert.equal(next.logs.length, 2);
  assert.match(next.logs[1].text, /2026-10-01/);
  assert.match(next.logs[1].text, /2026-10-05/);
  assert.match(next.logs[1].text, /SYNTHETIC-REPORT/);
  assert.equal(next.status, 'Awaiting council');
  assert.equal(next.deadline, original.deadline);
  assert.equal(next.due, original.due);
  assert.deepEqual(next.correspondence, original.correspondence);
  assert.equal(next.notes, original.notes);
  const draft = landlordReportDraft(record, next);
  assert.match(draft, /2026-11-01/);
  assert.match(draft, /Full notes and references/);
  assert.match(next.logs[1].text, /SYNTHETIC-CHASE/);
});
test('acknowledgement is not a resolved account; completed cases need explicit reopening for new follow-up dates', () => {
  const record = {...facts('newham'), confirmation: 'council-acknowledged'};
  record.draft = landlordReportDraft(record);
  assert.match(record.draft, /does not establish/);
  const original = landlordReportCase(record, null, 'synthetic-case', {
    now: day
  });
  assert.notEqual(original.status, 'Done');
  original.status = 'Done';
  assert.throws(
    () =>
      landlordReportCase(
        {...record, checkDate: '2026-12-10'},
        original,
        original.id,
        {now: day}
      ),
    /Reopen/
  );
  assert.equal(
    landlordReportCase(
      {...record, checkDate: '2026-12-10'},
      original,
      original.id,
      {now: day, reopen: true}
    ).status,
    'Needs you'
  );
});
test('strict shape, enum types, real dates and actual-report/chase clocks reject malformed data without changing originals', () => {
  const record = facts('newham');
  for (const patch of [
    {role: ['landlord']},
    {confirmation: ['unknown']},
    {draftStage: 5},
    {reportChannel: []},
    {reportDate: '2026-02-30'},
    {extra: 'private'},
    {accountReference: 'SYNTHETIC\nOTHER'}
  ])
    assert.equal(isValidLandlordReport({...record, ...patch}), false);
  assert.equal(
    validLandlordReportUpdate(
      undefined,
      {...record, reportDate: '2026-12-06'},
      day
    ),
    false
  );
  assert.throws(
    () => updateLandlordReport(record, {reportDate: '2026-12-06'}, day),
    /actually/
  );
  assert.equal(
    validLandlordReportUpdate(record, {...record, councilId: 'southwark'}, day),
    false
  );
  record.draft = landlordReportDraft(record);
  for (const date of ['2026-12-06', '2026-10-01'])
    assert.throws(
      () =>
        landlordReportCase(record, null, 'synthetic-case', {
          now: day,
          chase: {date, reference: '', note: ''}
        }),
      /real chase/
    );
  assert.equal(record.reportDate, '2026-10-02');
});
test('future contractual end dates remain distinct from actual departure and no personal check replaces a real deadline', () => {
  const record = updateLandlordReport(
    facts('newham'),
    {
      tenancyEnd: '2027-01-01',
      moveOutDate: '2026-11-30',
      checkDate: '2026-12-20'
    },
    day
  );
  const original = {
    ...landlordReportCase(record, null, 'synthetic-case', {now: day}),
    deadline: '2026-12-08',
    due: '2026-12-08',
    dateKind: 'notice'
  };
  const next = landlordReportCase(record, original, original.id, {now: day});
  assert.equal(next.due, '2026-12-08');
  assert.equal(next.landlordReport.checkDate, '2026-12-20');
  assert.equal(next.landlordReport.moveOutDate, '2026-11-30');
  assert.equal(next.landlordReport.tenancyEnd, '2027-01-01');
});

test('earlier hearing priority and long original chase notes survive repeat preparation without growing the draft beyond its limit', () => {
  const record = facts('newham');
  const existing = {
    ...landlordReportCase(record, null, 'synthetic-case', {now: day}),
    deadline: '2026-12-15',
    hearingDate: '2026-12-08',
    due: '2026-12-08',
    dateKind: 'notice',
    logs: Array.from({length: 10}, (_, i) => ({
      date: `2026-11-${String(i + 1).padStart(2, '0')}`,
      text:
        'Tenancy report chase recorded by me. ' +
        'Synthetic preserved note '.repeat(70)
    }))
  };
  const before = structuredClone(existing);
  const draft = landlordReportDraft(record, existing);
  assert(draft.length < 5000);
  assert.match(draft, /all 10 recorded chases/);
  assert.match(draft, /2026-11-10/);
  const next = landlordReportCase(
    {...record, draft, checkDate: '2026-12-20'},
    existing,
    existing.id,
    {now: day}
  );
  assert.equal(next.due, '2026-12-08');
  assert.equal(next.dateKind, 'notice');
  assert.deepEqual(next.logs, before.logs);
  assert.deepEqual(existing, before);
});
