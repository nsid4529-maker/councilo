import {escapeHTML as escape} from './model.js';
import {
  validNewhamProposal,
  newhamProposalToReading,
  capturedPdfFile
} from './newham-account-model.js';

export function initNewhamAccount({
  modal,
  council,
  getIdentityScope,
  getExpectedReading = () => null,
  onReviewReading,
  onCapturedFile,
  toast,
  canOpen = () => true
}) {
  let active = null;
  const pending = new Set();
  const current = context =>
    active === context &&
    context.identityScope === getIdentityScope() &&
    council().id === 'newham' &&
    context.panel.isConnected;
  const money = value =>
    value === null
      ? 'Not recorded'
      : new Intl.NumberFormat('en-GB', {
          style: 'currency',
          currency: 'GBP'
        }).format(value / 100);
  function clear() {
    for (const cancel of pending) cancel();
    pending.clear();
    active?.panel?.replaceChildren();
    active = null;
  }
  document.querySelector('#dialog').addEventListener('close', () => {
    if (!document.querySelector('#dialog').open) clear();
  });
  function request(context, type, payload) {
    return new Promise((resolve, reject) => {
      const requestId = crypto.randomUUID(),
        responseType = {
          BOROUGH_EXTENSION_PING: 'BOROUGH_EXTENSION_READY',
          BOROUGH_ACCOUNT_TABS: 'BOROUGH_ACCOUNT_TABS_RESULT',
          BOROUGH_ACCOUNT_READ: 'BOROUGH_ACCOUNT_READ_RESULT',
          BOROUGH_ACCOUNT_BILLS: 'BOROUGH_ACCOUNT_BILLS_RESULT',
          BOROUGH_ACCOUNT_BILL_READ: 'BOROUGH_ACCOUNT_BILL_RESULT'
        }[type];
      const finish = () => {
          clearTimeout(timer);
          window.removeEventListener('message', receive);
          pending.delete(cancel);
        },
        cancel = () => {
          finish();
          reject(new Error('The capture session closed.'));
        };
      const receive = event => {
        if (
          event.source !== window ||
          event.origin !== location.origin ||
          event.data?.requestId !== requestId ||
          event.data?.type !== responseType
        )
          return;
        finish();
        if (!current(context)) {
          reject(
            new Error('The Councilo account or council changed. Reopen capture.')
          );
          return;
        }
        if (
          type !== 'BOROUGH_EXTENSION_PING' &&
          (event.data.ok !== true ||
            event.data.identityScope !== context.identityScope)
        ) {
          reject(
            new Error(
              event.data.error ||
                'The helper could not read this account. Try again or use manual import.'
            )
          );
          return;
        }
        resolve(event.data);
      };
      const timer = setTimeout(
        () => {
          finish();
          reject(
            new Error(
              'The helper did not respond. Install or reload helper 0.5.0, reload these tabs, and try again. Manual import remains available.'
            )
          );
        },
        type === 'BOROUGH_EXTENSION_PING' ? 2500 : 45000
      );
      pending.add(cancel);
      window.addEventListener('message', receive);
      window.postMessage(
        {type, requestId, ...(payload ? {payload} : {})},
        location.origin
      );
    });
  }
  const error = (context, message) => {
    if (current(context))
      context.panel.querySelector('#capture-error').textContent = message;
  };
  async function run(context, work) {
    if (!current(context) || context.busy) return;
    context.busy = true;
    const controls = [...context.panel.querySelectorAll('button,input,select')];
    controls.forEach(node => (node.disabled = true));
    error(context, '');
    try {
      await work();
    } catch (failure) {
      error(context, failure.message);
    } finally {
      context.busy = false;
      if (current(context)) controls.forEach(node => (node.disabled = false));
    }
  }
  const payload = (context, bills = false) => ({
    council: 'newham',
    identityScope: context.identityScope,
    tabId: Number(context.panel.querySelector('#capture-tab').value),
    expectedAccountReference:
      context.proposal?.accountReference ||
      (!context.panel.querySelector('#capture-other').checked
        ? context.expected?.accountReference
        : null) ||
      null,
    expectedTaxYear: bills
      ? null
      : (!context.panel.querySelector('#capture-other').checked
          ? context.expected?.taxYear
          : null) || null
  });
  async function ready(context) {
    const helper = await request(context, 'BOROUGH_EXTENSION_PING');
    if (
      helper.accountCaptureVersion !== 1 ||
      helper.protocolVersion !== 4 ||
      helper.version !== '0.5.0'
    )
      throw new Error(
        'Install or reload browser helper 0.5.0 for account capture, then reload Councilo and the council tabs. Your current helper can still be used for\
 supported form tasks.'
      );
  }
  function open({mode = 'reading'} = {}) {
    if (!canOpen()) return false;
    if (council().id !== 'newham' || !getIdentityScope()) {
      toast(
        'Choose Newham and sign in to your Councilo workspace before reading a council account.'
      );
      return false;
    }
    clear();
    const expected = getExpectedReading(),
      context = {
        identityScope: getIdentityScope(),
        expected:
          expected?.council === 'newham' ? structuredClone(expected) : null,
        proposal: null,
        bills: [],
        busy: false
      };
    active = context;
    modal(
      mode === 'bills'
        ? 'Capture a Newham bill'
        : 'Refresh from your Newham account',
      `<div id="newham-account-panel"><p>Open and sign in to Newham yourself in Chrome. Choose the council tax account, then return here. The helper reads\
 visible figures; it never signs in, submits a form or makes a payment.</p><p>Reading the account may switch its Account details and Account activity tabs. It\
 does not refresh after you pay unless you request another reading. You review before any encrypted save.</p><p>Needs browser helper 0.5.0. <a\
 href="/borough-extension.zip" download>Download the updated helper</a>; reload the unpacked helper and both tabs in Chrome.</p><button type="button"\
 id="capture-find" class="button secondary">Find open council tabs</button><label class="field">Council portal tab<select id="capture-tab"><option value="">\
Find tabs first</option></select></label>${context.expected ? `<p>Current Councilo reading: account ••••\
 ${escape(context.expected.accountReference.slice(-4))},\
 tax year ${escape(context.expected.taxYear)}.</p>` : ''}<label class="checkbox-field"><input type="checkbox" id="capture-other"> I deliberately want to read a\
 different account or tax year. I will check it in the preview.</label><button type="button" id="capture-read" class="button primary">Read account\
 figures</button><div id="capture-preview"></div><hr><h3>Capture a bill</h3><p>First read the account here, or use its saved Councilo reference. Open the Bills\
 list yourself in the selected council tab, then return here. Only visible View Bill links are offered. A bill may belong to another tax year; check its date\
 during document review.</p><button type="button" id="capture-bills" class="button secondary">List bills in the selected tab</button><div\
 id="capture-bill-list"></div><p>Each bill selection lasts one minute. If a download is blocked, download it normally from Newham and add that file in Letters\
 and bills. Councilo cannot bypass browser blocks. Captured PDFs stay on this device until you redact and review the pages; originals are never uploaded.</p><p\
 id="capture-error" role="alert"></p></div>`
    );
    context.panel = document.querySelector('#newham-account-panel');
    const invalidate = () => {
      context.proposal = null;
      context.bills = [];
      context.panel.querySelector('#capture-preview').replaceChildren();
      context.panel.querySelector('#capture-bill-list').replaceChildren();
    };
    context.panel
      .querySelector('#capture-tab')
      .addEventListener('change', invalidate);
    context.panel
      .querySelector('#capture-other')
      .addEventListener('change', invalidate);
    context.panel.querySelector('#capture-find').addEventListener('click', () =>
      run(context, async () => {
        await ready(context);
        const result = await request(context, 'BOROUGH_ACCOUNT_TABS', {
          council: 'newham',
          identityScope: context.identityScope
        });
        if (!current(context)) return;
        if (
          !Array.isArray(result.tabs) ||
          result.tabs.length > 20 ||
          result.tabs.some(
            t =>
              !Number.isInteger(t.tabId) ||
              typeof t.label !== 'string' ||
              t.label.length > 80
          )
        )
          throw new Error(
            'The helper returned an invalid tab list. Reload it and try again.'
          );
        invalidate();
        context.panel.querySelector('#capture-tab').innerHTML =
          '<option value="">Choose a council portal tab</option>' +
          result.tabs
            .map(t => `<option value="${escape(t.tabId)}">${escape(t.label)}</option>`)
            .join('');
        if (!result.tabs.length)
          error(
            context,
            'No council portal tabs were found. Open your Newham account in Chrome, then find tabs again.'
          );
      })
    );
    context.panel.querySelector('#capture-read').addEventListener('click', () =>
      run(context, async () => {
        if (!context.panel.querySelector('#capture-tab').value)
          throw new Error('Find and choose a council portal tab first.');
        await ready(context);
        const expected = payload(context),
          result = await request(context, 'BOROUGH_ACCOUNT_READ', expected);
        if (!current(context)) return;
        const converted = newhamProposalToReading(result.proposal, expected);
        context.proposal = structuredClone(result.proposal);
        context.bills = [];
        context.panel.querySelector('#capture-bill-list').replaceChildren();
        renderPreview(context, converted);
      })
    );
    context.panel
      .querySelector('#capture-bills')
      .addEventListener('click', () =>
        run(context, async () => {
          const expected = payload(context, true);
          if (!context.panel.querySelector('#capture-tab').value)
            throw new Error('Find and choose a council portal tab first.');
          if (!expected.expectedAccountReference)
            throw new Error(
              'Read the account figures first so the bill is checked against the account you reviewed.'
            );
          await ready(context);
          const result = await request(
            context,
            'BOROUGH_ACCOUNT_BILLS',
            expected
          );
          if (!current(context)) return;
          if (
            !Array.isArray(result.bills) ||
            result.bills.length > 30 ||
            result.bills.some(
              b =>
                typeof b.id !== 'string' ||
                !/^[a-f0-9-]{36}$/.test(b.id) ||
                b.type !== 'bill' ||
                (b.date !== null &&
                  !(
                    typeof b.date === 'string' &&
                    /^\d{4}-\d{2}-\d{2}$/.test(b.date)
                  )) ||
                (b.taxYear !== null && typeof b.taxYear !== 'string') ||
                (b.amountPence !== null && !Number.isSafeInteger(b.amountPence))
            )
          )
            throw new Error(
              'The bill list could not be understood. Use the normal council download.'
            );
          context.bills = structuredClone(result.bills);
          renderBills(context, expected);
        })
      );
    return true;
  }
  function renderPreview(context, reading) {
    const p = context.proposal;
    context.panel.querySelector('#capture-preview').innerHTML =
      `<section><h3>Check the captured account</h3><p>Account ${escape(p.accountReference)}<br>${escape(p.address)}<br>Selected tax year\
 ${escape(p.taxYear)}</p><p>Selected-year balance: ${escape(money(reading.currentYearBalancePence))}<br>Explicit all-years balance:\
 ${escape(money(reading.allYearsBalancePence))}<br>Arrears: ${escape(money(reading.arrearsPence))}</p><p>Next payment shown:\
 ${reading.nextPayment ? `${escape(money(reading.nextPayment.amountPence))} · ${escape(reading.nextPayment.date)}` : 'Not recorded for this year'}<br>Last\
 received payment shown: ${reading.lastPayment ? `${escape(money(reading.lastPayment.amountPence))} · ${escape(reading.lastPayment.date)}` : 'Not recorded for\
 this year'}</p><p>${escape(p.instalments.length)} scheduled instalments and ${escape(p.payments.length)} payment-history rows read. Payments are not allocated\
 to instalments by Councilo.</p><label class="checkbox-field"><input type="checkbox" id="capture-confirm"> I checked the account, address and tax year. Open\
 these figures for review.</label><button type="button" id="capture-review" class="button primary">Review figures before saving</button><p>Nothing has been\
 saved. The next screen lets you check each amount and choose encrypted storage.</p></section>`;
    context.panel
      .querySelector('#capture-review')
      .addEventListener('click', () =>
        run(context, async () => {
          if (!context.panel.querySelector('#capture-confirm').checked)
            throw new Error(
              'Check the account, address and tax year before continuing.'
            );
          if (!validNewhamProposal(context.proposal))
            throw new Error('This capture is stale. Read the account again.');
          const candidate = newhamProposalToReading(
            context.proposal,
            payload(context)
          );
          const opened = await onReviewReading({
            capturedReading: candidate,
            capturedScope: context.identityScope
          });
          if (opened === false)
            throw new Error(
              'The figures review could not open. Nothing was saved.'
            );
          if (current(context)) clear();
        })
      );
  }
  function renderBills(context, expected) {
    const list = context.panel.querySelector('#capture-bill-list');
    list.innerHTML = context.bills.length
      ? `<label class="field">Visible bill link<select id="capture-bill">${context.bills.map((bill, index) => `<option value="${escape(bill.id)}">Bill\
 ${escape(index + 1)}${bill.date ? ' · ' + escape(bill.date) : ' · date not captured; check the document'}</option>`).join('')}</select></label><button\
 type="button" id="capture-bill-read" class="button secondary">Open this bill for local review</button>`
      : '<p>No supported View Bill links were found. Open the Bills list on Newham, or download the document normally and import it.</p>';
    if (!context.bills.length) return;
    context.panel
      .querySelector('#capture-bill-read')
      .addEventListener('click', () =>
        run(context, async () => {
          const id = context.panel.querySelector('#capture-bill').value;
          if (!context.bills.some(b => b.id === id))
            throw new Error('List the bills again before choosing one.');
          await ready(context);
          const result = await request(context, 'BOROUGH_ACCOUNT_BILL_READ', {
            ...expected,
            id
          });
          if (!current(context)) return;
          if (result.mime !== 'application/pdf')
            throw new Error('The council did not return a supported PDF.');
          const file = capturedPdfFile(result.pdfBase64);
          const opened = await onCapturedFile(file, {
            councilId: 'newham',
            identityScope: context.identityScope
          });
          if (opened === false)
            throw new Error(
              'The document review could not open. Download and import the bill manually.'
            );
          if (current(context)) clear();
        })
      );
  }
  return {open, clear};
}
