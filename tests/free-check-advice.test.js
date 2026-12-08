import test from 'node:test';
import assert from 'node:assert/strict';
import {adviceFor} from '../dist/free-check-advice.js';
import {COUNCILS} from '../dist/councils.js';

test('each supported council has independent local and national help plus a distinct council contact', () => {
  for (const council of ['newham', 'southwark']) {
    const contacts = adviceFor(council, 'discount');
    assert.equal(contacts.length, 3);
    assert.match(contacts[0].name, /Citizens Advice/);
    assert.equal(contacts[1].name, 'National Debtline');
    assert.match(contacts[2].description, /not an independent adviser/);
    for (const contact of contacts) {
      assert.deepEqual(Object.keys(contact).sort(), ['checkedAt', 'description', 'name', 'phone', 'url']);
      assert.equal(contact.checkedAt, '2026-12-06');
      assert.match(contact.phone, /^0[0-9 ]{10,14}$/);
      assert.equal(new URL(contact.url).protocol, 'https:');
      assert(!/partner|guaranteed|24\/7/i.test(contact.description));
    }
  }
  assert.equal(adviceFor('newham')[2].phone, COUNCILS.newham.paymentHelpGuidance.telephone);
  assert.equal(adviceFor('newham')[0].phone, '020 3855 5233');
  assert.match(adviceFor('newham')[0].description, /No same-day/);
  assert.match(adviceFor('southwark')[2].name, /switchboard/);
});

test('urgent debt topics lead with debt help; bereavement keeps emotional and financial help distinct', () => {
  for (const topic of ['summons', 'recovery', 'move-out', 'hardship']) {
    assert.equal(adviceFor('newham', topic)[0].name, 'National Debtline');
  }
  const contacts = adviceFor('southwark', 'bereavement');
  assert.equal(contacts.length, 4);
  assert.equal(contacts[0].name, 'Cruse Bereavement Support');
  assert.match(contacts[0].description, /does not give Council Tax, financial or legal advice/);
  assert(contacts.some(contact => contact.name === 'National Debtline'));
  assert.throws(() => adviceFor('lambeth'), /Newham or Southwark/);
  assert.throws(() => adviceFor('__proto__'), /Newham or Southwark/);
  contacts[0].phone = 'altered';
  assert.equal(adviceFor('southwark', 'bereavement')[0].phone, '0808 808 1677');
});
