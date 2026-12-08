import test from 'node:test';
import assert from 'node:assert/strict';
import {COUNCILS} from '../dist/councils.js';
import {buildDisputeRouteGuidance} from '../dist/council-dispute-route-guidance.js';
import {
  DISPUTE_ISSUES,
  disputeStages,
  resolveDisputeRoute
} from '../dist/dispute-route.js';

const councilFor = (id) => {
  const council = structuredClone(COUNCILS[id]);
  council.disputeRouteGuidance = buildDisputeRouteGuidance(council);
  return council;
};
const resolve = (council, issue, stage, now = '2026-12-06') =>
  resolveDisputeRoute({council, issue, stage, now});

for (const id of ['newham', 'southwark']) {
  test(`${id}: decision reviews, specific tribunal types and unknown stages`, () => {
    const council = councilFor(id);
    for (const issue of ['liability', 'discount', 'ctr']) {
      for (const stage of ['not-requested', 'awaiting'])
        assert.equal(resolve(council, issue, stage).route, 'council-review');
      for (const stage of ['review-rejected', 'no-reply-two-months']) {
        const answer = resolve(council, issue, stage);
        assert.equal(
          answer.route,
          issue === 'ctr' ? 'ctr-tribunal' : 'liability-tribunal'
        );
        assert.match(
          answer.links[0].url,
          issue === 'ctr'
            ? /council-tax-reduction-appeal/
            : /council-tax-liability-appeal/
        );
      }
      assert.equal(
        resolve(council, issue, 'final-response').status,
        'uncertain'
      );
      assert.equal(resolve(council, issue, 'unknown').route, 'clarify');
    }
    assert.match(
      resolve(council, 'ctr', 'not-requested').links[0].url,
      id === 'newham' ? /ctr-disputes-appeals\/5$/ : /appeal-decision$/
    );
  });
  test(`${id}: banding cannot be routed from an informal reply`, () => {
    const council = councilFor(id);
    for (const stage of ['not-requested', 'awaiting'])
      assert.equal(
        resolve(council, 'banding', stage).route,
        'valuation-office'
      );
    const answer = resolve(council, 'banding', 'formal-decision');
    assert.equal(answer.route, 'band-tribunal');
    assert.match(answer.nextStep, /informal band review/);
    assert.equal(
      resolve(council, 'banding', 'review-rejected').route,
      'clarify'
    );
  });
  test(`${id}: service and payment enquiry, complaint stages, delay and Ombudsman`, () => {
    const council = councilFor(id);
    for (const issue of ['service', 'payment']) {
      const matrix = {
        'not-contacted':
          issue === 'payment' ? 'payment-trace' : 'council-complaint',
        'enquiry-unresolved': 'council-complaint',
        'stage-one-awaiting': 'complaint-progress',
        'stage-one-reply': 'complaint-review',
        'stage-two-awaiting': 'complaint-progress',
        'final-response': 'ombudsman',
        delayed: 'ombudsman',
        unknown: 'clarify'
      };
      for (const [stage, route] of Object.entries(matrix)) {
        const answer = resolve(council, issue, stage);
        assert.equal(answer.route, route);
        assert.ok(
          answer.links.every((link) => !link.url.includes('valuationtribunal'))
        );
      }
    }
    assert.match(
      resolve(council, 'payment', 'not-contacted').nextStep,
      /trace|payment date/
    );
    assert.match(resolve(council, 'service', 'delayed').nextStep, /16 weeks/);
  });
  test(`${id}: court documents, mixed and unknown issues preserve safe boundaries`, () => {
    const council = councilFor(id);
    for (const stage of ['summons', 'liability-order', 'costs']) {
      const answer = resolve(council, 'court', stage);
      assert.equal(answer.route, 'court-advice');
      assert.match(answer.notes.join(' '), /not an appeal route/);
    }
    for (const issue of ['mixed', 'unknown'])
      assert.equal(resolve(council, issue, 'unknown').status, 'uncertain');
    assert.match(resolve(council, 'mixed', 'unknown').nextStep, /separately/);
    for (const [issue] of DISPUTE_ISSUES)
      for (const [stage] of disputeStages(
        issue,
        council.disputeRouteGuidance
      )) {
        const answer = resolve(council, issue, stage);
        assert.match(answer.boundary, /Nothing is submitted or saved/);
        assert.match(answer.boundary, /no personal deadline or recovery hold/);
        assert.ok(answer.links.length <= 2);
        assert.ok(answer.nextStep.length > 50);
      }
  });
  test(`${id}: stale, future, invalid and unsafe source links fail closed`, () => {
    for (const now of ['2027-01-06', '2026-12-05', '2026-02-30', 'invalid']) {
      const answer = resolve(councilFor(id), 'liability', 'not-requested', now);
      assert.equal(answer.status, 'needs-review');
      assert.deepEqual(answer.links, []);
    }
    for (const url of [
      'javascript:alert(1)',
      'https://www.lgo.org.uk.evil.test/',
      'https://www.lgo.org.uk@evil.test/',
      'https://www.lgo.org.uk:443/',
      'https://www.lgo.org.uk\\@evil.test/',
      'https://www.lgo.org.uk/ bad',
      id === 'newham'
        ? 'https://www.southwark.gov.uk/'
        : 'https://www.newham.gov.uk/'
    ]) {
      const council = councilFor(id);
      council.disputeRouteGuidance.bill.url = url;
      assert.deepEqual(
        resolve(council, 'liability', 'not-requested').links,
        []
      );
    }
    const council = councilFor(id);
    council.disputeRouteGuidance.ctrTribunal.availability = 'closed';
    assert.equal(
      resolve(council, 'ctr', 'review-rejected').status,
      'needs-review'
    );
  });
}
test('malicious, unsupported and mixed input cannot select an escalation', () => {
  const council = councilFor('newham');
  for (const issue of [
    '__proto__',
    '<img onerror=alert(1)>',
    ['liability', 'service'],
    null,
    {}
  ]) {
    const answer = resolve(council, issue, 'review-rejected');
    assert.equal(answer.status, 'uncertain');
    assert.deepEqual(answer.links, []);
  }
  assert.equal(
    resolve({...council, id: 'other'}, 'liability', 'review-rejected').status,
    'uncertain'
  );
  assert.equal(
    resolve({...council, id: 'southwark'}, 'liability', 'review-rejected')
      .status,
    'uncertain'
  );
  assert.equal(resolveDisputeRoute().status, 'uncertain');
});
test('missing or malformed config falls back without manufacturing stages or escalation', () => {
  for (const value of [null, {}, 'bad', [null]]) {
    const council = councilFor('newham');
    council.disputeRouteGuidance.reviewStages = value;
    assert.equal(
      resolve(council, 'liability', 'review-rejected').status,
      'uncertain'
    );
    council.disputeRouteGuidance.complaintNotes = value;
    assert.equal(
      resolve(council, 'service', 'final-response').status,
      'needs-review'
    );
  }
  const council = councilFor('newham');
  delete council.disputeRouteGuidance.complaintNotes;
  assert.equal(
    resolve(council, 'service', 'final-response').status,
    'needs-review'
  );
  delete council.disputeRouteGuidance.delayedComplaintStage;
  assert.equal(resolve(council, 'service', 'delayed').status, 'uncertain');
});
