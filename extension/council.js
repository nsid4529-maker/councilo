(async () => {
  if (window !== window.top) return;
  if (location.hostname === 'espws.necsws.com') {
    const reader = await import(chrome.runtime.getURL('newham-reading.js'));
    reader.installNewhamReader({chrome, document, location, window});
  }
  const policy = await import(chrome.runtime.getURL('policy.js'));
  const send = message => chrome.runtime.sendMessage(message);
  let response;
  try {
    response = await send({type: 'BOROUGH_JOB_GET'});
  } catch {
    return;
  }
  if (response?.status !== 'ready') return;
  let job = response.job,
    active = false,
    busy = false,
    planned = new Map(),
    generation = 0;
  const host = document.createElement('div');
  host.setAttribute('data-borough-assistant', '');
  Object.assign(host.style, {
    position: 'fixed',
    right: '16px',
    bottom: '16px',
    zIndex: '2147483647',
    width: 'min(380px, calc(100vw - 32px))'
  });
  const shadow = host.attachShadow({mode: 'closed'});
  shadow.innerHTML = `<style>:host{all:initial}section{font:15px/1.5 system-ui,sans-serif;color:#202640;background:white;border:2px solid\
 #7264ce;border-radius:14px;padding:18px;box-shadow:0 6px 35px #0003;max-height:70vh;overflow:auto}h2{font-size:18px;margin:0 0 8px}p{margin:8px\
 0}small{font-size:13px;color:#51586c}button{font:inherit;cursor:pointer;border:1px solid\
 #7264ce;border-radius:7px;background:#f0edff;color:#25213c;padding:7px 10px;margin:5px 5px 0 0}button:focus-visible{outline:3px solid\
 #342476;outline-offset:2px}button:disabled{opacity:.5;cursor:not-allowed}ul{padding-left:20px;margin:8px\
 0}#status{white-space:pre-wrap}#stop{background:white}</style><section aria-label="Councilo council assistant"><h2>Councilo council assistant</h2><small>Fill\
 reviewed details in your own council session. Navigate and submit on the council page yourself.</small><p id="status" role="status"></p><ul id="report"></ul>\
<div><button id="start" type="button">Start</button><button id="plan" type="button" hidden>Plan this step</button><button id="fill" type="button" hidden>Fill\
 this step</button><button id="stop" type="button">Stop</button></div></section>`;
  document.documentElement.append(host);
  const el = id => shadow.getElementById(id),
    say = text => {
      el('status').textContent = text;
    };
  say(
    'Review each page before filling it. Use the council page yourself for Next, Continue and final submission; the helper cannot verify those actions.'
  );
  const visible = node =>
    node.getClientRects().length > 0 &&
    getComputedStyle(node).visibility !== 'hidden' &&
    getComputedStyle(node).display !== 'none';
  function label(node) {
    const labelled = node.getAttribute('aria-labelledby');
    if (labelled)
      return labelled
        .split(/\s+/)
        .map(id => document.getElementById(id)?.textContent || '')
        .join(' ')
        .trim();
    return node.labels?.length
      ? Array.from(node.labels)
          .map(item => item.textContent)
          .join(' ')
          .trim()
      : (node.getAttribute('aria-label') || '').trim();
  }
  function field(node, index) {
    const type =
      node.tagName === 'TEXTAREA'
        ? 'textarea'
        : node.tagName === 'SELECT'
          ? 'select'
          : node.type || 'text';
    const text = label(node);
    const secret =
      type === 'password' ||
      policy.credentialLabel(text) ||
      node.autocomplete === 'one-time-code';
    const oldPlan = planned.get(node);
    return {
      node,
      id: `f${index}`,
      label: text,
      type,
      visible: visible(node),
      disabled: node.disabled || node.matches(':disabled'),
      readOnly: node.readOnly,
      required:
        node.required ||
        node.getAttribute('aria-required') === 'true' ||
        /\*|\(required\)/i.test(text),
      value: secret ? '' : node.value,
      dateFormat: (node.getAttribute('placeholder') || '').trim().toLowerCase(),
      plannedFact:
        oldPlan && oldPlan.label === text && oldPlan.type === type
          ? oldPlan.factKey
          : undefined,
      secret
    };
  }
  function snapshot() {
    const fields = Array.from(
      document.querySelectorAll('input:not([type="hidden"]),textarea,select')
    )
      .filter(visible)
      .map(field);
    const buttons = Array.from(
      document.querySelectorAll(
        'button,input[type="submit"],input[type="button"]'
      )
    )
      .filter(node => visible(node) && !node.disabled)
      .map(node => ({
        node,
        label: node.tagName === 'INPUT' ? node.value : node.textContent.trim()
      }));
    const headings = Array.from(document.querySelectorAll('h1,h2,h3,legend'))
      .filter(visible)
      .map(node => node.textContent)
      .join(' ');
    const declaration = fields.some(item => policy.protectedLabel(item.label));
    const dangerButtons = buttons.some(item =>
      /\b(submit|send|pay now|make payment|confirm|agree|accept|finish|complete application)\b/i.test(
        item.label
      )
    );
    const captcha = Array.from(
      document.querySelectorAll('iframe,[data-sitekey]')
    ).some(
      node =>
        visible(node) &&
        (/captcha|recaptcha|hcaptcha/i.test(
          `${node.getAttribute('src')} ${node.getAttribute('title')}`
        ) ||
          node.hasAttribute('data-sitekey'))
    );
    const wrongAuthority =
      location.hostname === 'espws.necsws.com' &&
      !/\bLondon Borough of Newham\b/i.test(document.title);
    const blocked =
      wrongAuthority ||
      declaration ||
      dangerButtons ||
      captcha ||
      fields.some(item => item.secret) ||
      /\b(declaration|payment|sign in|log in|login|captcha|verification)\b/i.test(
        headings
      );
    const inspected = fields
      .filter(item => !['submit', 'button', 'reset'].includes(item.type))
      .map(item => {
        const direction =
          job.payload.task === undefined || job.payload.task === 'moving';
        const directionRadio =
          direction &&
          item.type === 'radio' &&
          policy.directionChoice(
            job.payload.council,
            job.payload.direction,
            item.label
          );
        const tenureRadio = policy.tenureChoice(
          job.payload.council,
          job.payload.facts.tenure,
          {id: item.node.id, label: item.label, type: item.type}
        );
        const radio =
          Boolean(item.node.name) &&
          !item.disabled &&
          !item.readOnly &&
          (directionRadio || tenureRadio);
        const differingRadio =
          radio &&
          Array.from(document.querySelectorAll('input[type="radio"]')).some(
            node =>
              node.name === item.node.name &&
              node.checked &&
              !node.isSameNode(item.node)
          );
        const result = radio
          ? {
              kind: differingRadio
                ? 'conflict'
                : item.node.checked
                  ? 'matching'
                  : 'fill',
              radio: true,
              fact: tenureRadio ? 'tenure' : 'moving direction'
            }
          : policy.fieldValue(
              job.payload.council,
              item,
              job.payload.facts,
              item.plannedFact,
              job.payload
            );
        const satisfied =
          item.type === 'radio'
            ? Array.from(document.querySelectorAll('input[type="radio"]')).some(
                node => node.name === item.node.name && node.checked
              )
            : item.type === 'checkbox'
              ? item.node.checked
              : Boolean(item.value?.trim()) && item.node.checkValidity();
        return {
          ...item,
          result,
          known: result.kind !== 'unsupported' && result.kind !== 'missing',
          satisfied,
          conflict: result.kind === 'conflict'
        };
      });
    const next = buttons.filter(item =>
      ['next', 'continue'].includes(policy.normaliseLabel(item.label))
    );
    return {
      fields: inspected,
      blocked,
      next,
      knownFields: inspected.filter(item => item.known).length
    };
  }
  function report(state) {
    el('report').replaceChildren();
    for (const item of state.fields) {
      if (!item.label || ['matching'].includes(item.result.kind)) continue;
      if (item.result.kind === 'unsupported' && !item.required) continue;
      const li = document.createElement('li');
      li.textContent = `${item.label.slice(0, 160)}: ${item.result.kind === 'fill' ? `ready from\
 ${item.result.fact}` : item.result.kind === 'conflict' ? 'existing value differs — left unchanged' : item.result.kind === 'missing' ? 'missing confirmed\
 detail' : 'complete manually'}`;
      el('report').append(li);
    }
  }
  async function refresh() {
    const token = generation;
    const current = await send({type: 'BOROUGH_JOB_GET'});
    if (token !== generation) return false;
    if (
      current?.status !== 'ready' ||
      !policy.isCouncilURL(location.href, current.job.payload.council)
    ) {
      clear();
      say(current?.message || 'This session is no longer available.');
      return false;
    }
    job = current.job;
    return true;
  }
  function clear() {
    generation++;
    active = false;
    job = null;
    planned.clear();
    for (const id of ['start', 'plan', 'fill']) el(id).hidden = true;
    el('report').replaceChildren();
  }
  chrome.runtime.onMessage.addListener((message, sender) => {
    if (
      sender.id === chrome.runtime.id &&
      message?.type === 'BOROUGH_JOB_REVOKED'
    ) {
      clear();
      say(
        'The Councilo workspace session changed or became unavailable. Temporary helper facts were removed. Start again from Councilo.'
      );
    }
  });
  function run(fn) {
    return async event => {
      if (!event.isTrusted || busy) return;
      const token = generation;
      busy = true;
      try {
        await fn();
      } catch {
        if (token === generation)
          say(
            'The helper could not complete this step. Review the council page yourself; entered fields may have been saved by the council.'
          );
      } finally {
        busy = false;
      }
    };
  }
  el('start').addEventListener(
    'click',
    run(async () => {
      if (!(await refresh())) return;
      active = true;
      el('start').hidden = true;
      el('fill').hidden = false;
      el('plan').hidden = !job.payload.aiConsent;
      const state = snapshot();
      report(state);
      say(
        state.blocked
          ? 'This is a protected or unverified page. Complete this step yourself; the helper will not fill it.'
          : 'Review the fields listed below, then choose Fill this step.'
      );
    })
  );
  el('plan').addEventListener(
    'click',
    run(async () => {
      if (!active || !(await refresh())) return;
      const state = snapshot();
      if (state.blocked) {
        say(
          'AI planning is paused on login, verification, payment or declaration pages.'
        );
        return;
      }
      const fields = state.fields.filter(
        item =>
          !item.secret &&
          !policy.protectedLabel(item.label) &&
          ['text', 'email', 'date', 'tel', 'textarea'].includes(item.type) &&
          item.label
      );
      const result = await send({
        type: 'BOROUGH_JOB_PLAN',
        fields: fields.map(item => ({
          id: item.id,
          label: item.label.slice(0, 200),
          type: item.type
        }))
      });
      if (!active || !job) return;
      if (result?.status !== 'ready') {
        say(
          result?.message ||
            'AI planning is unavailable. Verified field mapping remains available.'
        );
        return;
      }
      planned.clear();
      for (const mapping of result.mappings) {
        const item = fields.find(item => item.id === mapping.fieldId);
        if (item)
          planned.set(item.node, {
            label: item.label,
            type: item.type,
            factKey: mapping.factKey
          });
      }
      report(snapshot());
      say(
        'A mapping plan is ready. Review the fields before choosing Fill this step. No fields have changed yet.'
      );
    })
  );
  el('fill').addEventListener(
    'click',
    run(async () => {
      if (!active || !(await refresh())) return;
      const fillGeneration = generation;
      const state = snapshot();
      if (state.blocked) {
        say('This page needs you. No fields were filled.');
        return;
      }
      let count = 0;
      for (const item of state.fields) {
        if (
          !active ||
          !job ||
          fillGeneration !== generation ||
          !policy.jobAvailable(job, location.href)
        ) {
          clear();
          say(
            'This helper session changed or expired. Review any values already entered and start again from Councilo.'
          );
          return;
        }
        if (item.result.kind !== 'fill') continue;
        if (
          !item.node.isConnected ||
          !visible(item.node) ||
          item.node.matches(':disabled') ||
          item.node.readOnly ||
          label(item.node) !== item.label
        )
          continue;
        if (item.result.radio) {
          const group = Array.from(
            document.querySelectorAll('input[type="radio"]')
          ).filter(node => node.name === item.node.name);
          if (group.some(node => node.checked && !node.isSameNode(item.node)))
            continue;
          item.node.checked = true;
        } else {
          const current = policy.fieldValue(
            job.payload.council,
            field(item.node, 0),
            job.payload.facts,
            item.plannedFact,
            job.payload
          );
          if (current.kind !== 'fill') continue;
          const prototype =
            item.node.tagName === 'TEXTAREA'
              ? HTMLTextAreaElement.prototype
              : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(prototype, 'value').set.call(
            item.node,
            current.value
          );
        }
        item.node.dispatchEvent(new Event('input', {bubbles: true}));
        item.node.dispatchEvent(new Event('change', {bubbles: true}));
        count++;
      }
      report(snapshot());
      say(
        `${count} field${count === 1 ? '' : 's'} filled. Check the values on the council page. Unknown and differing values were left alone. Review and\
 navigate using the council page yourself.`
      );
    })
  );
  el('stop').addEventListener('click', async event => {
    if (!event.isTrusted) return;
    clear();
    say(
      'Stopped here. Existing council form entries remain for you to review or clear.'
    );
    try {
      const stopped = await send({type: 'BOROUGH_JOB_STOP'});
      if (stopped?.status !== 'stopped') throw new Error('Cleanup unconfirmed');
      say(
        'Stopped. Temporary helper details were removed. Existing council form entries remain for you to review or clear.'
      );
    } catch {
      say(
        'Stopped here. Background cleanup could not be confirmed; close this council tab to end the helper session. Existing form entries remain for you to\
 review.'
      );
    }
  });
  setTimeout(
    () => {
      clear();
      say(
        'The 30-minute session expired. Temporary helper details are no longer available.'
      );
    },
    Math.max(0, job.expiresAt - Date.now())
  );
})();
