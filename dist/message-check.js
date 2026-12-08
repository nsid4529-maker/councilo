import {
  COUNCIL_MESSAGE_GUIDANCE,
  MESSAGE_GUIDANCE_CHECKED,
  MESSAGE_GUIDANCE_REVIEW,
} from './council-message-guidance.js';
import {guidanceStatus} from './guidance-status.js';

// Parse text locally only; never resolve, fetch or return a clickable copy of an incoming link.
export function checkCouncilMessage(councilId, input, {asOf} = {}) {
  if (!['newham', 'southwark'].includes(councilId))
    throw new Error('Choose Newham or Southwark first.');
  const config = COUNCIL_MESSAGE_GUIDANCE[councilId];
  const current = guidanceStatus(
    {
      checked: MESSAGE_GUIDANCE_CHECKED,
      reviewAfter: MESSAGE_GUIDANCE_REVIEW,
      availability: 'guidance-only',
      applicability: 'Incoming Council Tax message links',
    },
    asOf === undefined ? {} : {asOf},
  ).current;
  const result = {
    state: 'unreadable',
    host: '',
    current,
    message:
      'Enter one full http(s) link or a domain name. This check cannot read a QR code, sender address, attachment or shortened-link destination.',
    caution:
      'Never pay from a message link. A matching council domain does not prove a message or destination is safe. Sender names and displayed link\
 text can be misleading. Open the council website independently to check your account and payment instructions.',
    guidance: current
      ? config.note
      : 'The message guidance needs a fresh review. Check the council website independently.',
    checked: MESSAGE_GUIDANCE_CHECKED,
  };
  if (typeof input !== 'string' || input.length > 2000) return result;
  const text = input.trim();
  if (!text || /[\s\\\u0000-\u001f\u007f]/.test(text)) return result;
  const candidate = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(text)
    ? `https://${text}`
    : text;
  try {
    const url = new URL(candidate);
    if (!['http:', 'https:'].includes(url.protocol)) return result;
    const authority = candidate.match(/^https?:\/\/([^/?#]+)/i)?.[1];
    if (
      !authority ||
      url.username ||
      url.password ||
      url.port ||
      authority.toLowerCase() !== url.hostname ||
      !/^[a-z0-9.-]+$/.test(url.hostname) ||
      url.hostname
        .split('.')
        .some(
          (label) =>
            !label ||
            label.startsWith('xn--') ||
            label.startsWith('-') ||
            label.endsWith('-'),
        )
    ) {
      return {
        ...result,
        state: 'unusual',
        message:
          'This link has unusual or disguised address syntax, credentials, a port or an internationalised name. Do not use it; verify independently.',
      };
    }
    if (url.protocol !== 'https:')
      return {
        ...result,
        state: 'unusual',
        host: url.hostname,
        message:
          'This link does not use HTTPS. Do not use it; verify independently. HTTPS alone would not prove safety either.',
      };
    const matches =
      url.hostname === config.domain ||
      url.hostname.endsWith('.' + config.domain);
    return {
      ...result,
      state: matches ? 'council-domain' : 'unrecognised',
      host: url.hostname,
      message: matches
        ? 'The hostname is under the selected council’s domain. This is a text comparison, not verification of the message, website content or\
 any redirects. Do not use the message link to pay.'
        : `This is not a ${config.name} council-domain address. Do not use it to pay or give details.`,
      caution: matches ? result.caution : 'A different domain does not establish fraud. Shorteners and third-party services cannot be verified here. ' +
        result.caution,
    };
  } catch {
    return result;
  }
}
