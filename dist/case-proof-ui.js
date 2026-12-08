import {escapeHTML as escape} from './model.js';
import {caseProofCandidates, caseProofMatches, caseProofReferences} from './case-proof.js';
import {
  paymentPackComparisons,
  paymentPackCandidates,
  paymentPackRecordMatches,
  buildPaymentEvidencePack,
} from './payment-evidence-pack.js';

export function initCaseProof({
  modal,
  council,
  getIdentityScope,
  getSessionEpoch,
  getCurrentCase,
  onSessionInvalid,
  openArchive,
  getPayments = () => [],
}) {
  let active = null;
  const current = (c) =>
    active === c &&
    c.panel?.isConnected &&
    c.scope === getIdentityScope() &&
    c.epoch === getSessionEpoch() &&
    c.councilId === council().id &&
    c.signature === JSON.stringify(getCurrentCase(c.item.id));
  function clear() {
    const old = active;
    active = null;
    old?.panel?.replaceChildren();
  }
  async function request(c, path) {
    if (!current(c)) throw new Error('This case or workspace changed. Reopen its evidence.');
    const response = await fetch(path, {credentials: 'same-origin', cache: 'no-store'});
    if (!current(c)) throw new Error('This case or workspace changed. Reopen its evidence.');
    if (response.status === 401) {
      clear();
      onSessionInvalid?.();
      throw new Error('Sign in again to review evidence.');
    }
    if (!response.ok || !response.headers.get('content-type')?.includes('application/json'))
      throw new Error(
        'This archived copy is unavailable. Keep your original and check Letters and bills.',
      );
    const value = await response.json();
    if (!current(c)) throw new Error('This case or workspace changed. Reopen its evidence.');
    if (value.identityScope !== c.scope) {
      clear();
      onSessionInvalid?.();
      throw new Error('The signed-in workspace changed.');
    }
    return value;
  }
  function message(c, text) {
    if (current(c)) c.status.textContent = text;
  }
  async function show(c, summary) {
    if (!current(c) || c.busy) return;
    const revision = ++c.revision;
    const previewCurrent = () => current(c) && c.revision === revision;
    c.busy = true;
    c.pages.replaceChildren();
    message(c, 'Loading your reviewed copy…');
    try {
      const value = await request(c, '/api/documents?id=' + encodeURIComponent(summary.id));
      if (value.pending || !caseProofMatches(value.record, summary, c.item, c.councilId))
        throw new Error(
          'This source changed, is incomplete or belongs to a different case. Reopen the evidence list.',
        );
      if (!previewCurrent()) return;
      const record = value.record;
      const facts = document.createElement('p');
      facts.textContent =
        `${record.metadata.documentType} · ${record.metadata.accountReference || 'Account not recorded'} · ` +
        `${record.metadata.taxYear || 'Tax year not recorded'} · document date ${record.metadata.noticeDate || 'not recorded'}. ` +
        'Check that these pages are the notification receipt or proof you need; an archived copy does not establish delivery or a recovery hold.';
      c.pages.append(facts);
      const label = document.createElement('label'),
        consent = document.createElement('input');
      consent.type = 'checkbox';
      label.append(
        consent,
        ' I reviewed this redacted copy and want to download it to this device.',
      );
      c.pages.append(label);
      record.pages.forEach((page, index) => {
        const figure = document.createElement('figure'),
          img = document.createElement('img'),
          button = document.createElement('button');
        img.src = 'data:image/png;base64,' + page.png;
        img.alt = `Reviewed redacted page ${index + 1}`;
        img.style.maxWidth = '100%';
        button.type = 'button';
        button.className = 'button secondary';
        button.textContent = `Download redacted page ${index + 1}`;
        button.addEventListener('click', async () => {
          if (!previewCurrent() || c.busy) return;
          if (!consent.checked) {
            message(c, 'Review the copy and confirm downloading first.');
            return;
          }
          c.busy = true;
          try {
            // Recheck a copy removed or changed since preview before creating a device download.
            const fresh = await request(c, '/api/documents?id=' + encodeURIComponent(summary.id));
            if (
              fresh.pending ||
              !caseProofMatches(fresh.record, summary, c.item, c.councilId) ||
              JSON.stringify(fresh.record.pages) !== JSON.stringify(record.pages)
            )
              throw new Error('This copy changed. Review it again.');
            if (!previewCurrent() || !consent.checked) return;
            const link = document.createElement('a');
            link.href = 'data:image/png;base64,' + page.png;
            link.download = `borough-proof-${record.id}-page-${index + 1}.png`;
            link.click();
            message(
              c,
              'Download requested on this device. Nothing was sent to the council; retain the original receipt too.',
            );
          } catch (error) {
            message(c, error.message);
          } finally {
            c.busy = false;
          }
        });
        figure.append(img, button);
        c.pages.append(figure);
      });
      message(
        c,
        'Copy opened. Review the pages before downloading or using them in an urgent query.',
      );
    } catch (error) {
      message(c, error.message);
    } finally {
      c.busy = false;
    }
  }
  function preparePack(c, comparison, summaries) {
    if (!current(c) || c.busy) return;
    c.pages.replaceChildren();
    const revision = ++c.revision;
    const payments = structuredClone(getPayments());
    const paymentsSignature = JSON.stringify(payments);
    const packCurrent = () =>
      current(c) && c.revision === revision && paymentsSignature === JSON.stringify(getPayments());
    const choices = paymentPackCandidates(summaries, payments, comparison, c.item, c.councilId);
    const heading = document.createElement('h3'),
      query = document.createElement('pre');
    heading.textContent = comparison.source === 'legacy-log'
      ? 'Choose proof for this older saved comparison — verify the original note'
      : 'Choose proof for this saved comparison';
    query.textContent = comparison.text;
    c.pages.append(heading, query);
    const selected = [];
    for (const choice of choices) {
      const label = document.createElement('label'),
        checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      label.append(
        checkbox,
        ` Receipt ${choice.id.slice(-8)} · ${choice.metadata.noticeDate || 'date unknown'} · ` +
          `${choice.metadata.accountReference} · ${choice.metadata.taxYear}`,
      );
      c.pages.append(label);
      selected.push({choice, checkbox});
    }
    const prepare = document.createElement('button');
    prepare.type = 'button';
    prepare.className = 'button secondary';
    prepare.textContent = 'Review selected copies for the pack';
    c.pages.append(prepare);
    message(
      c,
      `${choices.length} matching archived receipts available. Choose up to six. Missing proof will be listed, never assumed attached.`,
    );
    prepare.addEventListener('click', async () => {
      if (!packCurrent() || c.busy) return;
      const chosen = selected
        .filter((value) => value.checkbox.checked)
        .map((value) => value.choice);
      if (!chosen.length || chosen.length > 6) {
        message(c, 'Choose one to six receipt copies first.');
        return;
      }
      c.busy = true;
      try {
        const records = [];
        for (const summary of chosen) {
          const result = await request(c, '/api/documents?id=' + encodeURIComponent(summary.id));
          if (!packCurrent()) return;
          if (
            result.pending ||
            !paymentPackRecordMatches(
              result.record,
              summary,
              payments,
              comparison,
              c.item,
              c.councilId,
            )
          )
            throw new Error('A receipt changed or no longer matches. Reopen the evidence list.');
          records.push(result.record);
          // Enforce the pack limits as each copy arrives rather than retaining an oversized result.
          buildPaymentEvidencePack({
            item: c.item,
            councilId: c.councilId,
            comparison,
            payments,
            summaries: chosen,
            records,
          });
        }
        if (!packCurrent()) return;
        const html = buildPaymentEvidencePack({
          item: c.item,
          councilId: c.councilId,
          comparison,
          payments,
          summaries: chosen,
          records,
        });
        c.pages.replaceChildren();
        c.pages.append(heading, query);
        for (const [index, record] of records.entries()) {
          const label = document.createElement('p');
          label.textContent = `Attachment ${index + 1}: ${record.id}`;
          c.pages.append(label);
          record.pages.forEach((page, pageIndex) => {
            const image = document.createElement('img');
            image.src = 'data:image/png;base64,' + page.png;
            image.alt = `Attachment ${index + 1}, reviewed redacted page ${pageIndex + 1}`;
            image.style.maxWidth = '100%';
            c.pages.append(image);
          });
        }
        const label = document.createElement('label'),
          consent = document.createElement('input'),
          download = document.createElement('button');
        consent.type = 'checkbox';
        label.append(
          consent,
          ' I reviewed this query and every attached redacted page, and want this private pack saved on my device.',
        );
        download.type = 'button';
        download.className = 'button';
        download.textContent = 'Download unsent payment evidence pack';
        c.pages.append(label, download);
        const missing = comparison.referenceIds.filter(
          (id) => !records.some((record) => record.id === id),
        );
        message(
          c,
          `Pack preview: ${records.length} copies; ${missing.length} referenced copies not attached; ` +
            `${comparison.unlinkedCount} payment lines have no linked proof. Other proof references are unverified. Nothing has been sent.`,
        );
        download.addEventListener('click', async () => {
          if (!packCurrent() || c.busy) return;
          if (!consent.checked) {
            message(c, 'Review the query and all pages, then confirm the private download.');
            return;
          }
          c.busy = true;
          try {
            for (let index = 0; index < chosen.length; index++) {
              const fresh = await request(
                c,
                '/api/documents?id=' + encodeURIComponent(chosen[index].id),
              );
              if (!packCurrent()) return;
              if (
                fresh.pending ||
                !paymentPackRecordMatches(
                  fresh.record,
                  chosen[index],
                  payments,
                  comparison,
                  c.item,
                  c.councilId,
                ) ||
                JSON.stringify(fresh.record.pages) !== JSON.stringify(records[index].pages)
              )
                throw new Error('A copy changed. Review the pack again.');
            }
            if (!packCurrent() || !consent.checked) return;
            const url = URL.createObjectURL(new Blob([html], {type: 'text/html;charset=utf-8'}));
            try {
              const link = document.createElement('a');
              link.href = url;
              link.download = `borough-payment-evidence-${c.councilId}.html`;
              link.click();
            } finally {
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }
            message(
              c,
              'Private printable HTML pack downloaded. Nothing was sent to the council or an enforcement agent.',
            );
          } catch (error) {
            message(c, error.message);
          } finally {
            c.busy = false;
          }
        });
      } catch (error) {
        message(c, error.message);
      } finally {
        c.busy = false;
      }
    });
  }
  async function open(item) {
    clear();
    if (
      !getIdentityScope() ||
      !item ||
      !['newham', 'southwark'].includes(council().id) ||
      JSON.stringify(item) !== JSON.stringify(getCurrentCase(item.id))
    )
      return false;
    const c = {
      item: structuredClone(item),
      signature: JSON.stringify(item),
      scope: getIdentityScope(),
      epoch: getSessionEpoch(),
      councilId: council().id,
      busy: false,
      revision: 0,
    };
    active = c;
    modal('Review notification and payment proof', '<div id="case-proof-panel"></div>');
    c.panel = document.querySelector('#case-proof-panel');
    if (!c.panel) {
      active = null;
      return false;
    }
    c.panel.innerHTML = `<p>${escape(council().name)} · ${escape(item.title)}</p>
      <p>Review your actual receipt or redacted copy alongside the original notice. This does not send evidence, cancel a summons or pause recovery.</p>
      <p>Downloads contain private information. Sharing remains your separate action; Councilo will not share these pages.</p>
      <div id="case-proof-list"></div><div id="case-proof-pages"></div><p id="case-proof-status" role="status">Loading linked evidence…</p>
      <button type="button" id="case-proof-archive" class="button secondary">Add or review evidence in Letters and bills</button>`;
    c.status = c.panel.querySelector('#case-proof-status');
    c.pages = c.panel.querySelector('#case-proof-pages');
    c.panel.querySelector('#case-proof-archive').addEventListener('click', () => {
      if (current(c) && !c.busy) openArchive();
    });
    c.busy = true;
    try {
      const value = await request(c, '/api/documents');
      if (!Array.isArray(value.documents))
        throw new Error('The archive list could not be verified.');
      const choices = caseProofCandidates(value.documents, item, c.councilId);
      const list = c.panel.querySelector('#case-proof-list');
      for (const choice of choices) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'button secondary';
        button.textContent =
          `Review ${choice.metadata.documentType} · ${choice.metadata.noticeDate || 'date not recorded'} · ` +
          `${choice.metadata.accountReference || 'account not recorded'} · ${choice.id.slice(-8)}`;
        button.addEventListener('click', () => show(c, choice));
        list.append(button);
      }
      for (const comparison of paymentPackComparisons(item, c.councilId)) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'button secondary';
        button.textContent = `Prepare payment evidence pack · ${comparison.source === 'legacy-log' ? 'older saved note' : 'comparison'} ` +
          `${comparison.date} · ${comparison.accountReference} · ${comparison.taxYear}`;
        button.addEventListener('click', () => preparePack(c, comparison, value.documents));
        list.append(button);
      }
      const unavailable = caseProofReferences(item).filter(
        (id) => !choices.some((choice) => choice.id.toLowerCase() === id),
      );
      message(
        c,
        `${choices.length} reviewed copies available for this case. ` +
          (unavailable.length
            ? `${unavailable.length} referenced copies are unavailable or do not match. `
            : '') +
          (!choices.length
            ? 'Add the receipt in Letters and bills and select this case. Do not invent a submission date or receipt.'
            : 'Choose a copy to inspect.'),
      );
    } catch (error) {
      message(c, error.message);
    } finally {
      c.busy = false;
    }
    return true;
  }
  return {open, clear};
}
