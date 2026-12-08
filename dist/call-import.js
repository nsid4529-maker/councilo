import {
  freshCorrespondence,
  recordCorrespondence,
  updateCorrespondenceFollowUp,
  correspondenceCase,
  correspondenceDraftSnapshot
} from './correspondence-model.js';
import {refundDraft} from './refund-model.js';
export const CALL_AUDIO_MAX_BYTES = 6 * 1024 * 1024;
export const CALL_TRANSCRIPT_MAX = 20000;
export const CALL_SUMMARY_MAX = 3600;
export const CALL_AUDIO_FORMATS = {
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  webm: 'audio/webm'
};
const callText = (value, max) =>
  typeof value === 'string' &&
  value.length <= max &&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);
const callExact = (value, keys) =>
  value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).length === keys.length &&
  keys.every(key => Object.hasOwn(value, key));
export function validateCallAudio(bytes, format) {
  if (
    !(bytes instanceof Uint8Array) ||
    bytes.length < 12 ||
    bytes.length > CALL_AUDIO_MAX_BYTES ||
    typeof format !== 'string' ||
    !Object.hasOwn(CALL_AUDIO_FORMATS, format)
  )
    throw new Error(
      'Choose an audio-only WAV, MP3, M4A or WebM excerpt up to 6 MiB.'
    );
  const ascii = (start, length) =>
    String.fromCharCode(...bytes.slice(start, start + length));
  const valid =
    format === 'wav'
      ? ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WAVE'
      : format === 'mp3'
        ? ascii(0, 3) === 'ID3' ||
          (bytes[0] === 255 && (bytes[1] & 224) === 224)
        : format === 'm4a'
          ? ascii(4, 4) === 'ftyp'
          : bytes[0] === 26 &&
            bytes[1] === 69 &&
            bytes[2] === 223 &&
            bytes[3] === 163;
  if (!valid)
    throw new Error(
      'The audio contents do not match the selected file format. Export a supported audio excerpt; nothing was uploaded.'
    );
  return true;
}
export function callAudioBase64(bytes) {
  let result = '';
  for (let i = 0; i < bytes.length; i += 32768)
    result += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(result);
}
export function decodeCallAudio(value, format) {
  if (
    typeof value !== 'string' ||
    value.length > Math.ceil(CALL_AUDIO_MAX_BYTES / 3) * 4 ||
    value.length % 4 !== 0 ||
    /[^A-Za-z0-9+/=]/.test(value)
  )
    throw new Error('Invalid bounded audio encoding.');
  let bytes;
  try {
    bytes = Uint8Array.from(atob(value), char => char.charCodeAt(0));
  } catch {
    throw new Error('Invalid bounded audio encoding.');
  }
  if (callAudioBase64(bytes) !== value)
    throw new Error('Invalid bounded audio encoding.');
  validateCallAudio(bytes, format);
  return bytes;
}
export function validCallSummary(value) {
  return (
    callExact(value, ['summary', 'uncertainties']) &&
    callText(value.summary, CALL_SUMMARY_MAX) &&
    value.summary.trim() !== '' &&
    Array.isArray(value.uncertainties) &&
    value.uncertainties.length <= 8 &&
    value.uncertainties.every(item => callText(item, 200) && item.trim() !== '')
  );
}
export function validCallSuggestions(value) {
  return (
    callExact(value, [
      'transcript',
      'summary',
      'uncertainties',
      'reviewRequired',
      'identityScope',
      'caseId',
      'council'
    ]) &&
    callText(value.transcript, CALL_TRANSCRIPT_MAX) &&
    value.transcript.trim() !== '' &&
    validCallSummary({
      summary: value.summary,
      uncertainties: value.uncertainties
    }) &&
    value.reviewRequired === true &&
    typeof value.identityScope === 'string' &&
    /^[a-f0-9]{64}$/.test(value.identityScope) &&
    callText(value.caseId, 100) &&
    value.caseId.trim() !== '' &&
    ['newham', 'southwark'].includes(value.council)
  );
}
export function reviewedCallCase(existing, input, {now, reopen = false} = {}) {
  if (
    !callExact(input, [
      'id',
      'date',
      'reference',
      'summary',
      'nextAction',
      'checkDate',
      'reviewed',
      'source'
    ]) ||
    input.reviewed !== true ||
    !['recording', 'manual'].includes(input.source) ||
    !callText(input.summary, CALL_SUMMARY_MAX) ||
    !input.summary.trim()
  )
    throw new Error(
      'Review the call summary before saving. Unknown details stay unknown.'
    );
  const prefix =
    input.source === 'recording'
      ? 'Summary of an imported call recording, checked and edited by me. Audio and full transcript are not stored with this case.'
      : 'My telephone note, entered manually. No recording was transcribed.';
  const text =
    prefix +
    '\n\n' +
    input.summary +
    '\n\nThis resident record is not independent proof of council receipt, a recovery hold, payment or case resolution.';
  const outgoing = correspondenceDraftSnapshot(
    existing,
    existing?.type === 'refund' && existing.refund
      ? refundDraft(existing.refund)
      : ''
  );
  let record = recordCorrespondence(
    existing.correspondence || freshCorrespondence(),
    {
      id: input.id,
      receivedOn: input.date,
      channel: 'phone-note',
      text,
      reference: input.reference,
      documentId: '',
      outgoingDraft: outgoing
    },
    now
  );
  record = updateCorrespondenceFollowUp(record, {
    nextAction: input.nextAction,
    checkDate: input.checkDate
  });
  return correspondenceCase(record, existing, {reopen});
}
