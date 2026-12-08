import {COUNCILS} from './councils.js';

const checkedAt = '2026-12-06';
const national = {
  name: 'National Debtline',
  description: 'Free, independent debt advice. If you have a summons or enforcement notice, have the notice and its dates ready. ' +
    'Check current opening hours on their website; drafting a letter does not pause recovery.',
  phone: '0808 808 4000',
  url: 'https://nationaldebtline.org/get-help/call/',
  checkedAt
};
const local = {
  newham: {
    name: 'Citizens Advice Newham',
    description: 'Independent local advice. Request an appointment on Mondays, 10–10:30am, except public holidays. ' +
      'No same-day appointments; availability is limited. Their website lists other ways to get help.',
    phone: '020 3855 5233',
    url: 'https://eastendcab.org.uk/newham/',
    checkedAt
  },
  southwark: {
    name: 'Citizens Advice Southwark',
    description: 'Independent local advice for people living or working in Southwark. Telephone and face-to-face options; ' +
      'check opening times and availability on their website.',
    phone: '0808 278 7849',
    url: 'https://citizensadvicesouthwark.org.uk/advice/',
    checkedAt
  }
};
const bereavement = {
  name: 'Cruse Bereavement Support',
  description: 'Free emotional support after a death. This helpline does not give Council Tax, financial or legal advice. ' +
    'Check opening times; someone may not be available immediately.',
  phone: '0808 808 1677',
  url: 'https://www.cruse.org.uk/get-support/helpline/',
  checkedAt
};
const councilContacts = {
  newham: {
    name: 'Newham Council Tax team',
    description: 'Council staff can discuss your bill and payment difficulties. This is the council, not an independent adviser.',
    phone: COUNCILS.newham.paymentHelpGuidance.telephone,
    url: COUNCILS.newham.help,
    checkedAt
  },
  southwark: {
    name: 'Southwark Council switchboard',
    description: 'Ask to be put through to the Council Tax team. This is the general council switchboard, not an independent adviser.',
    phone: '020 7525 5000',
    url: 'https://www.southwark.gov.uk/about-council/contact-us',
    checkedAt
  }
};

// These are public contact routes, not Councilo partners or a staffed Councilo helpline.
export function adviceFor(councilId, topic = '') {
  if (!Object.hasOwn(local, councilId)) throw new Error('Choose Newham or Southwark.');
  const contacts = ['summons', 'recovery', 'move-out', 'hardship'].includes(topic)
    ? [national, local[councilId], councilContacts[councilId]]
    : [local[councilId], national, councilContacts[councilId]];
  if (topic === 'bereavement') contacts.unshift(bereavement);
  return contacts.map(contact => ({...contact}));
}
