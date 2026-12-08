import test from 'node:test';
import assert from 'node:assert/strict';
import {checkCouncilMessage} from '../dist/message-check.js';
const check = (text, council = 'newham') => checkCouncilMessage(council, text, {asOf: '2026-12-06'});

test('domain comparison is bounded to the selected council and never authenticates a message', () => {
  for (const [council, domain] of [['newham', 'newham.gov.uk'], ['southwark', 'southwark.gov.uk']]) {
    for (const input of [domain, `https://www.${domain}/`, `https://email.${domain}/private?token=secret#secret`]) {
      const result = check(input, council);
      assert.equal(result.state, 'council-domain');
      assert.match(result.message, /not verification/);
      assert.match(result.caution, /Never pay from a message link/);
      assert.match(result.caution, /does not prove/);
      assert(!JSON.stringify(result).includes('secret'));
    }
  }
  assert.equal(check('https://southwark.gov.uk/').state, 'unrecognised');
  assert.throws(() => check('https://newham.gov.uk', 'lambeth'), /Choose Newham or Southwark/);
});

test('suffix, path, query, credentials, encoded hosts and lookalikes never get a council-domain result', () => {
  const hostile = [
    'https://newham.gov.uk.evil.test', 'https://notnewham.gov.uk', 'https://evil.test/newham.gov.uk',
    'https://evil.test/?next=https://newham.gov.uk', 'https://newham.gov.uk@evil.test/',
    'https://evil.test@newham.gov.uk/', 'https://user:secret@newham.gov.uk/',
    'https://newham.gov.uk:443/', 'https://newham.gov.uk:8443/', 'https://newham.gov.uk./',
    'https://%6eewham.gov.uk/', 'https://newham。gov.uk/', 'https://nеwham.gov.uk/',
    'https://xn--newham-9jg.gov.uk/', 'https://xn--test.newham.gov.uk/',
    'https://newham.gov.uk\\@evil.test', 'https://newham.gov.uk\n.evil.test',
    'http://newham.gov.uk', 'https://127.0.0.1/newham.gov.uk', 'https://[::1]/',
    'javascript:alert(1)', 'data:text/html,<h1>newham.gov.uk</h1>', '//newham.gov.uk',
    'https:////newham.gov.uk', 'https://newham.gov.uk%00.evil.test', 'ctax@email.newham.gov.uk',
    '<a href="https://evil.test">newham.gov.uk</a>', 'https://newham.gov.uk https://evil.test',
    'https://-bad.newham.gov.uk', 'https://bad-.newham.gov.uk'
  ];
  for (const text of hostile) assert.notEqual(check(text).state, 'council-domain', text);
});

test('malformed values and stale public guidance remain cautious without an outgoing URL', () => {
  for (const value of [null, {}, 42, '', 'a'.repeat(2001), 'not a url', 'https://', '\u0000https://newham.gov.uk'])
    assert.equal(check(value).state, 'unreadable');
  const result = checkCouncilMessage('newham', 'https://newham.gov.uk/private?token=synthetic', {asOf: '2027-03-06'});
  assert.equal(result.current, false);
  assert.match(result.guidance, /fresh review/);
  assert.equal(Object.hasOwn(result, 'url'), false);
  assert(!JSON.stringify(result).includes('synthetic'));
});

test('a mismatched host leads with a plain non-payment verdict without declaring third parties fraudulent', () => {
  for(const [council,name] of [['newham','Newham'],['southwark','Southwark']]) {
    for(const host of [`${council}.gov.uk.refund-ctax.com`,'espws.necsws.com','short.example']) {
      const result=check(`https://${host}/private?reference=synthetic`,council);
      assert.equal(result.state,'unrecognised');
      assert.equal(result.message,`This is not a ${name} council-domain address. Do not use it to pay or give details.`);
      assert.match(result.caution,/different domain does not establish fraud/);
      assert(!JSON.stringify(result).includes('synthetic'));assert(!Object.hasOwn(result,'url'));
    }
  }
});
