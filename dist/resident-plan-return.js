import {MOMENTS} from './resident-moments.js';

function context({moment, council} = {}) {
  const choice = MOMENTS.find(item => item.id === moment);
  if (!choice) throw new Error('Choose what is happening before keeping a return link.');
  if (council && !['newham', 'southwark', 'unknown'].includes(council)) throw new Error('Choose a supported council or not sure.');
  return {moment: choice.id, council: ['newham', 'southwark'].includes(council) ? council : ''};
}

export function createPlanReturnURL(base, input) {
  if (typeof base !== 'string' || base.length > 4096) throw new Error('Open Councilo in your browser first.');
  const selected = context(input), origin = new URL(base);
  if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password || origin.hostname.length > 253) {
    throw new Error('Open Councilo in your browser first.');
  }
  const url = new URL('/free-check.html', origin.origin);
  url.searchParams.set('moment', selected.moment);
  if (selected.council) url.searchParams.set('council', selected.council);
  return url.href;
}

export function createPlanMailto({base, moment, council} = {}) {
  const link = createPlanReturnURL(base, {moment, council});
  const body = 'My Councilo return link:\r\n' + link +
    '\r\n\r\nThis reopens the questions. My answers, dates and private details are not saved in this link.' +
    '\r\nI must choose the recipient and send this email myself. Councilo has sent nothing.';
  return `mailto:?subject=${encodeURIComponent('My Councilo return link')}&body=${encodeURIComponent(body)}`;
}

export function createPlanText(plan) {
  const fail = () => {throw new Error('Open a complete plan before downloading it.');};
  const text = (value, limit) => {
    if (typeof value !== 'string' || !value.trim() || value.length > limit || /[\x00-\x1f\x7f]/.test(value)) fail();
    return value.trim();
  };
  if (!plan || typeof plan !== 'object' || Array.isArray(plan) ||
      !['', 'newham', 'southwark'].includes(plan.council) || !Array.isArray(plan.steps) ||
      plan.steps.length < 1 || plan.steps.length > 5) fail();
  if (plan.related !== undefined && (!Array.isArray(plan.related) || plan.related.length > 1)) fail();
  const council = {newham: 'Newham', southwark: 'Southwark'}[plan.council] || 'Council not confirmed';
  const lines = ['Councilo — Council Tax steps', council, '',
    'Nothing has been sent, agreed or awarded. This copy does not change a bill, payment requirement or deadline.', ''];
  if (typeof plan.checked === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(plan.checked) &&
      Number.isFinite(Date.parse(plan.checked)) && new Date(plan.checked).toISOString().slice(0, 10) === plan.checked) {
    lines.push(`Guidance checked: ${plan.checked}`, 'Check current council guidance before acting.', '');
  }
  if (plan.current === false) lines.push('Some guidance needs a fresh check. Use the current council guidance.', '');
  if (plan.context !== undefined) {
    if (!Array.isArray(plan.context) || plan.context.length > 2) fail();
    for (const value of plan.context) lines.push(text(value, 200));
    if (plan.context.length) lines.push('');
  }
  for (const [index, step] of [...plan.steps, ...(plan.related || [])].entries()) {
    if (!step || typeof step !== 'object' || !step.action || typeof step.action !== 'object') fail();
    if (index >= plan.steps.length && typeof step.action.url !== 'string') fail();
    const title = text(step.title, 160), detail = text(step.detail, 600), label = text(step.action.label, 160);
    let route;
    if (typeof step.action.url === 'string' && !step.action.topic && !step.action.kind) {
      const raw = text(step.action.url, 2048);
      if (/%0[ad]/i.test(raw)) fail();
      let url;
      try {url = new URL(raw);} catch {fail();}
      if (!['https:', 'tel:'].includes(url.protocol) || url.username || url.password) fail();
      route = `${label}: ${url.href}`;
    } else if (!step.action.url && !step.action.topic && step.action.kind === 'bill-check') {
      route = `${label}: reopen Councilo and choose Compare my bill. No bill figures are stored in this plan.`;
    } else if (!step.action.url && !step.action.topic && step.action.kind === 'bereavement-support') {
      route = `${label}: reopen Councilo, choose More problems, then Support after a death. No request has been sent.`;
    } else if (!step.action.url && !step.action.kind && ['wrong-start', 'move-out', 'recovery', 'hardship',
      'instalments', 'discount-removal', 'discounts'].includes(step.action.topic)) {
      route = `${label}: reopen this plan in Councilo to use its letter tool.`;
    } else fail();
    if (index === plan.steps.length) lines.push('Other support', '');
    lines.push(index < plan.steps.length ? `${index + 1}. ${title}` : title, detail, route, '');
  }
  if (plan.caveats !== undefined) {
    if (!Array.isArray(plan.caveats) || plan.caveats.length > 40) fail();
    lines.push('Important details', ...plan.caveats.map(value => text(value, 2000)), '');
  }
  if (plan.sources !== undefined) {
    if (!Array.isArray(plan.sources) || plan.sources.length > 40) fail();
    lines.push('Council guidance and sources');
    for (const source of plan.sources) {
      if (!source || typeof source !== 'object') fail();
      const label = text(source.label || source.title || 'Council guidance', 200), raw = text(source.url, 2048);
      let url;
      try {url = new URL(raw);} catch {fail();}
      if (url.protocol !== 'https:' || url.username || url.password || /%0[ad]/i.test(raw)) fail();
      lines.push(`${label}: ${url.href}`);
    }
    lines.push('');
  }
  lines.push('This is an ordinary file, not an encrypted case file. Keep it private.',
    'It does not save private answers in Councilo or schedule a reminder.');
  return lines.join('\n') + '\n';
}

// shortcut: current plans are English; embed a Unicode font before adding translated PDF plans.
export function createPlanPDF(plan) {
  const text = createPlanText(plan), pages = [[]];
  const special = {'€':128, '‘':145, '’':146, '“':147, '”':148, '•':149, '–':150, '—':151, '…':133};
  const literal = value => '(' + [...value].map(character => {
    const code = special[character] ?? character.charCodeAt(0);
    if (code > 255 || code < 32 || (character.charCodeAt(0) >= 128 && character.charCodeAt(0) < 160))
      throw new Error('This plan contains text the PDF cannot display. Please contact Councilo.');
    return code >= 128 ? '\\' + code.toString(8).padStart(3, '0') : /[()\\]/.test(character) ? '\\' + character : character;
  }).join('') + ')';
  // Conservative Helvetica widths keep long words and URLs inside the printable area.
  const width = character => character === ' ' ? 3.1 : /[mwMW@]/.test(character) ? 11.2
    : /[A-Z]/.test(character) ? 8.6 : /[a-z0-9£]/.test(character) ? 6.2 : /[.,:;'"!|()\[\]{}\/\\-]/.test(character) ? 4 : 11.2;
  const wrap = (paragraph, heading) => {
    const result = []; let line = '', size = 0;
    for (const character of paragraph) {
      if (size + width(character) > (heading ? 450 : 495)) {
        const split = line.lastIndexOf(' ');
        if (split > 0) {
          result.push(line.slice(0, split)); line = line.slice(split + 1);
          size = [...line].reduce((total, value) => total + width(value), 0);
        } else {result.push(line); line = ''; size = 0;}
      }
      line += character; size += width(character);
    }
    if (line) result.push(line);
    return result;
  };
  let y = 790;
  for (const [index, paragraph] of text.trimEnd().split('\n').entries()) {
    if (!paragraph) {y -= 9; continue;}
    const heading = index === 0 || /^\d\. /.test(paragraph) || ['Important details', 'Council guidance and sources'].includes(paragraph);
    const lines = wrap(paragraph, heading), height = 16;
    if (y - Math.min(lines.length + (heading ? 2 : 0), 4) * height < 60) {pages.push([]); y = 790;}
    const uri = paragraph.match(/(?:https:\/\/|tel:)\S+/)?.[0];
    for (const line of lines) {
      if (y < 60) {pages.push([]); y = 790;}
      pages.at(-1).push({line, y, heading, uri}); y -= height;
    }
  }
  const objects = ['', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
  const add = value => {objects.push(value); return objects.length;};
  const pageIds = pages.map((lines, index) => {
    const content = lines.map(({line, y, heading}) =>
      `BT /${heading ? 'F2' : 'F1'} 11 Tf 0.15 0.16 0.18 rg 1 0 0 1 50 ${y} Tm ${literal(line)} Tj ET`).join('\n') +
      `\nBT /F1 9 Tf 0.4 g 1 0 0 1 50 35 Tm ${literal('Councilo | Page ' + (index + 1) + ' of ' + pages.length)} Tj ET`;
    const stream = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    const links = lines.filter(line => line.uri).map(({y, uri}) => add(
      `<< /Type /Annot /Subtype /Link /Rect [50 ${y - 3} 545 ${y + 11}] /Border [0 0 0] /A << /S /URI /URI ${literal(uri)} >> >>`));
    return add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${stream} 0 R ` +
      `/Annots [${links.map(id => id + ' 0 R').join(' ')}] >>`);
  });
  objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[1] = `<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map(id => id + ' 0 R').join(' ')}] >>`;
  let pdf = '%PDF-1.4\n', offsets = [0];
  objects.forEach((object, index) => {offsets.push(pdf.length); pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;});
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
    offsets.slice(1).map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

function calendarText(value) {
  return value.replaceAll('\\', '\\\\').replace(/\r\n|\r|\n/g, '\\n').replaceAll(';', '\\;').replaceAll(',', '\\,');
}

function foldLine(value) {
  const encoder = new TextEncoder();
  let line = '', width = 0, result = '';
  for (const character of value) {
    const size = encoder.encode(character).length;
    if (width + size > 75) {result += line + '\r\n'; line = ' '; width = 1;}
    line += character; width += size;
  }
  return result + line;
}

export function createPlanCalendar(input = {}) {
  context(input);
  const date = input.date;
  if (typeof date !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) {
    throw new Error('Copy a valid date you chose or read yourself. Councilo does not calculate a deadline.');
  }
  const day = date.replaceAll('-', '');
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, '0')).join('');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Councilo//Resident date//EN', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT', `UID:${id}@borough.local.invalid`, `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${day}`, `SUMMARY:${calendarText('Council Tax date to check')}`,
    'DESCRIPTION:Date entered by you in Councilo. Check the original notice or your own plans. ' +
      'No deadline was calculated and nothing was submitted. Calendar reminders depend on your calendar settings.',
    'CLASS:PRIVATE', 'TRANSP:TRANSPARENT', 'END:VEVENT', 'END:VCALENDAR'];
  return lines.map(foldLine).join('\r\n') + '\r\n';
}
