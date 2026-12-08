import test from 'node:test';
import assert from 'node:assert/strict';
import {noticeCountdown} from '../dist/notice-countdown.js';

const count = (input, now = '2026-12-05T12:00:00Z', councilId = 'newham') =>
  noticeCountdown(input, {
    now: new Date(now),
    councilId,
    source: 'Reviewed synthetic reminder'
  });

test('exact reviewed deadlines show upcoming, today and passed dates for both councils without outcome claims', () => {
  for (const council of ['newham', 'southwark']) {
    for (const [deadline, days, state] of [
      ['2026-12-07', 2, 'upcoming'],
      ['2026-12-05', 0, 'today'],
      ['2026-12-04', -1, 'past']
    ]) {
      const input = {
          deadline,
          deadlineReviewed: true,
          noticeDate: '2026-12-01'
        },
        before = structuredClone(input);
      const result = count(input, undefined, council);
      assert.equal(result.days, days);
      assert.equal(result.state, state);
      assert.match(result.warnings.join(' '), /does not establish/);
      assert.match(
        result.warnings.join(' '),
        /does not enable desktop or phone notifications/
      );
      assert.deepEqual(input, before);
    }
  }
});

test('London summer midnight and DST changes count civil dates, not elapsed24-hour periods', () => {
  const input = {deadline: '2026-07-02', deadlineReviewed: true};
  assert.equal(count(input, '2026-07-01T22:59:59Z').days, 1);
  assert.equal(count(input, '2026-07-01T23:00:00Z').days, 0);
  assert.equal(
    count(
      {deadline: '2026-03-30', deadlineReviewed: true},
      '2026-03-28T23:30:00Z'
    ).days,
    2
  );
  assert.equal(
    count(
      {deadline: '2026-03-30', deadlineReviewed: true},
      '2026-03-29T23:30:00Z'
    ).days,
    0
  );
  assert.equal(
    count(
      {deadline: '2026-10-26', deadlineReviewed: true},
      '2026-10-24T23:30:00Z'
    ).days,
    1
  );
  assert.equal(
    count(
      {deadline: '2026-10-26', deadlineReviewed: true},
      '2026-10-25T23:30:00Z'
    ).days,
    1
  );
});

test('leap days, year boundaries and impossible dates are explicit', () => {
  assert.equal(
    count(
      {deadline: '2028-03-01', deadlineReviewed: true},
      '2028-02-28T12:00:00Z'
    ).days,
    2
  );
  assert.equal(
    count(
      {deadline: '2028-02-29', deadlineReviewed: true},
      '2028-03-01T12:00:00Z'
    ).days,
    -1
  );
  assert.equal(
    count(
      {deadline: '2027-01-01', deadlineReviewed: true},
      '2026-12-31T12:00:00Z'
    ).days,
    1
  );
  for (const deadline of [
    '2026-02-29',
    '2026-04-31',
    '01/12/2026',
    ['2026-12-06'],
    '<script>bad</script>'
  ]) {
    assert.equal(count({deadline, deadlineReviewed: true}).state, 'conflict');
    assert.equal(count({deadline, deadlineReviewed: true}).days, null);
  }
});

test('missing deadline is not invented from reminder date and unreviewed dates are never counted', () => {
  const unknown = count({
    deadline: '',
    deadlineReviewed: true,
    noticeDate: '2026-12-01'
  });
  assert.equal(unknown.state, 'unknown');
  assert.equal(unknown.days, null);
  assert.equal(unknown.deadline, '');
  for (const deadlineReviewed of [false, undefined, 'true', 1]) {
    const result = count({deadline: '2026-12-08', deadlineReviewed});
    assert.equal(result.state, 'unreviewed');
    assert.equal(result.days, null);
  }
});

test('conflicting records, future notice dates and invalid current dates suppress countdown without replacing originals', () => {
  for (const input of [
    {deadline: '2026-12-07', conflictingDeadline: '2026-12-08'},
    {deadline: '2026-12-07', noticeDate: '2026-12-08'},
    {deadline: '2026-12-01', noticeDate: '2026-12-02'},
    {deadline: '2026-12-07', conflictingDeadline: 'unknown'}
  ]) {
    const before = structuredClone(input),
      result = count({...input, deadlineReviewed: true});
    assert.equal(result.state, 'conflict');
    assert.equal(result.days, null);
    assert.deepEqual(input, before);
  }
  assert.equal(
    count({
      deadline: '2026-12-07',
      deadlineReviewed: true,
      conflictingDeadline: '2026-12-07'
    }).days,
    2
  );
  assert.equal(
    count({deadline: '2026-12-07', deadlineReviewed: true}, 'invalid').days,
    null
  );
  const outsideISOYear = noticeCountdown(
    {deadline: '2026-12-07', deadlineReviewed: true},
    {councilId: 'newham', now: new Date(8640000000000000)}
  );
  assert.equal(outsideISOYear.state, 'conflict');
  assert.equal(outsideISOYear.days, null);
  assert.equal(
    count({deadline: '2026-12-07', deadlineReviewed: true}, undefined, 'other')
      .days,
    null
  );
});
