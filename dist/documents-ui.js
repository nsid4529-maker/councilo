import {escapeHTML as escape, validDate} from './model.js';
import {
  DOCUMENT_TYPES,
  DOCUMENT_MAX_PAGES,
  DOCUMENT_MAX_BYTES,
  sanitiseRasterPng,
  validDocumentInput,
  validInstalmentProposals,
  validReviewedBillSchedule
} from './documents-model.js';

const documentFieldLabels = {
  documentType: 'Document type',
  accountReference: 'Council tax account reference',
  taxYear: 'Tax year',
  noticeDate: 'Date on document',
  deadline: 'Exact deadline',
  hearingDate: 'Hearing date',
  totalPence: 'Printed amount'
};
const documentMetadataLabels = {
  ...documentFieldLabels,
  printedCostsPence: 'Printed summons costs (separate figure)'
};
const docLabels = {
  bill: 'Bill',
  reminder: 'Reminder',
  'final-notice': 'Final notice',
  summons: 'Summons',
  enforcement: 'Enforcement / liability order',
  confirmation: 'Confirmation',
  other: 'Other council tax letter'
};
const pngBase64 = bytes => {
  let value = '';
  for (let i = 0; i < bytes.length; i += 8192)
    value += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(value);
};
const pngBytes = dataURL =>
  Uint8Array.from(atob(dataURL.split(',')[1]), char => char.charCodeAt(0));
const moneyFromText = value => {
  if (!value.trim()) return null;
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(value))
    throw new Error(
      'Enter the printed amount in pounds, without a currency symbol or commas.'
    );
  const [whole, fraction = ''] = value.replace(/^-/, '').split('.'),
    pence = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(pence) || pence > 1e9)
    throw new Error('Check the printed amount.');
  return value.startsWith('-') ? -pence : pence;
};

export function initDocuments({
  modal,
  council,
  getCases,
  getIdentityScope,
  onSessionInvalid,
  onReviewedBill,
  onSaveCase,
  reviewBillFacts,
  setBusy = () => {},
  canOpen = () => true
}) {
  let active = null,
    epoch = 0,
    busyOwner = null;
  const current = context =>
    active === context &&
    context.epoch === epoch &&
    context.panel.isConnected &&
    context.identityScope === getIdentityScope() &&
    context.council.id === council().id;
  function reset() {
    epoch++;
    active?.billFactsEditor?.clear();
    active?.cancelRead?.();
    if (active) for (const page of active.pages || []) page.bitmap?.close?.();
    active = null;
    if (busyOwner) {
      busyOwner = null;
      setBusy(false);
    }
  }
  document.querySelector('#dialog').addEventListener('close', () => {
    if (!document.querySelector('#dialog').open) reset();
  });
  async function request(context, path = '/api/documents', options = {}) {
    const token = epoch,
      expected = context.identityScope;
    const response = await fetch(path, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...options
    });
    let value;
    try {
      value = await response.json();
    } catch {
      throw new Error(
        'The archive response could not be read. Your source remains on your device.'
      );
    }
    if (token !== epoch || !current(context))
      throw new Error('The document session closed.');
    if (
      response.status === 401 ||
      value?.code === 'IDENTITY_CHANGED' ||
      (response.ok &&
        (value.identityScope !== expected || getIdentityScope() !== expected))
    ) {
      reset();
      onSessionInvalid?.();
      throw new Error('The signed-in account changed. Reopen documents.');
    }
    if (!response.ok)
      throw new Error(
        value.error ||
          'Document storage is unavailable. Keep the source on your device.'
      );
    return value;
  }
  function error(context, message) {
    if (current(context)) {
      const node = context.panel.querySelector('[data-document-error]');
      node.textContent = message;
      if (message) node.scrollIntoView?.({block: 'nearest'});
    }
  }
  async function busy(context, work) {
    if (context.busy || !current(context)) return;
    context.busy = true;
    busyOwner = context;
    setBusy(true);
    const controls = [...context.panel.querySelectorAll('button,input,select')];
    controls.forEach(node => {
      node.disabled = true;
    });
    try {
      await work();
    } catch (failure) {
      error(context, failure.message);
    } finally {
      context.busy = false;
      if (busyOwner === context) {
        busyOwner = null;
        setBusy(false);
      }
      if (current(context))
        controls.forEach(node => {
          node.disabled = false;
        });
    }
  }
  function open(documentId = null) {
    if (!canOpen()) return;
    reset();
    const selected = council(),
      identityScope = getIdentityScope();
    modal(
      'Letters and bills',
      `<div id="documents-panel"><p data-document-error role="alert"></p><div data-document-content>${
        identityScope
          ? 'Loading your saved letters and\
 bills…'
          : 'Sign in to Councilo and load your workspace, then reopen Letters and bills.'
      }</div></div>`
    );
    const context = {
      epoch,
      council: selected,
      identityScope,
      panel: document.querySelector('#documents-panel'),
      pages: [],
      busy: false,
      indexRevision: null,
      documents: [],
      id: crypto.randomUUID()
    };
    active = context;
    if (identityScope)
      busy(context, async () => {
        await loadArchive(context);
        if (documentId && current(context))
          await viewDocument(context, documentId);
      });
  }
  async function openCapturedFile(file, {councilId, identityScope} = {}) {
    if (
      !canOpen() ||
      councilId !== 'newham' ||
      council().id !== councilId ||
      !identityScope ||
      identityScope !== getIdentityScope() ||
      file?.type !== 'application/pdf' ||
      !Number.isSafeInteger(file.size) ||
      file.size <= 0 ||
      file.size > 10 * 1024 * 1024 ||
      typeof file.arrayBuffer !== 'function'
    )
      return false;
    reset();
    const selected = council();
    modal(
      'Review captured Newham bill',
      '<div id="documents-panel"><p data-document-error role="alert"></p><div data-document-content>Opening the captured PDF locally. No original file is\
 uploaded.</div></div>'
    );
    const context = {
      epoch,
      council: selected,
      identityScope,
      panel: document.querySelector('#documents-panel'),
      pages: [],
      busy: false,
      indexRevision: null,
      documents: [],
      id: crypto.randomUUID()
    };
    active = context;
    await busy(context, async () => {
      await loadArchive(context);
      if (!current(context)) return;
      renderIntake(context);
      await readFile(context, file);
    });
    if (active === context && !current(context)) {
      reset();
      context.panel.replaceChildren();
    }
    return current(context) && context.pages.length > 0;
  }
  async function loadArchive(context) {
    const result = await request(context);
    context.indexRevision = result.revision;
    context.documents = result.documents;
    renderArchive(context);
  }
  function renderArchive(context) {
    context.cancelRead?.();
    const items = context.documents.filter(
      document => document.council === context.council.id
    );
    context.panel.querySelector('[data-document-content]').innerHTML =
      `<p>Keep copies of ${escape(context.council.name)} letters and bills with private details hidden. Originals remain on your device. You check the details\
 before saving. Optional AI help is available after you hide private details; it does not verify what the council says.</p><button type="button" class="button\
 primary" id="document-add">Add an image or PDF</button>${
   items.length
     ? `<ul>${items
         .map(
           item => `<li><strong>\
${escape(docLabels[item.metadata.documentType])}</strong> · ${escape(item.metadata.noticeDate || 'Date not recorded')} · ${escape(item.pageCount)}\
 page(s)${item.status === 'pending' ? ' · Save not yet confirmed; view or remove pending copy' : ''} <button type="button" class="button secondary"\
 data-document-open="${escape(item.id)}">View redacted copy</button></li>`
         )
         .join('')}</ul>`
     : '<p>No letters or bills saved for this council yet. Add a\
 document above, hide private details, then review the dates and amounts before saving.</p>'
 }`;
    context.panel
      .querySelector('#document-add')
      .addEventListener('click', () => renderIntake(context));
    context.panel
      .querySelectorAll('[data-document-open]')
      .forEach(button =>
        button.addEventListener('click', () =>
          busy(context, () =>
            viewDocument(context, button.dataset.documentOpen)
          )
        )
      );
  }
  function renderIntake(context) {
    context.cancelRead?.();
    for (const page of context.pages) page.bitmap?.close?.();
    context.pages = [];
    context.id = crypto.randomUUID();
    context.sourceKind = null;
    context.panel.querySelector('[data-document-content]').innerHTML =
      `<h3>1. Choose your document</h3><p>Next, hide private details, check the dates and amounts, then choose whether to save. Nothing is saved until you\
 confirm.</p><p>Choose a photo/image or PDF (up to ${escape(DOCUMENT_MAX_PAGES)} pages, 12 MB). It is opened only on this device. To redact means to hide\
 private details. Drag black rectangles over PINs, passwords, payment-card/bank information and any private details you do not need. Originals and hidden PDF\
 text are never sent to Councilo.</p><p>Nothing is extracted automatically. Optional AI suggestions require your separate consent after you review and redact\
 every page. Compare each rendered page with your original. You must check every page; only the flattened redacted images will be saved.</p><label\
 class="field">Choose your council tax document<input id="document-file" type="file" accept="image/png,image/jpeg,image/webp,application/pdf"></label><div\
 id="document-pages"></div><div id="document-metadata" hidden></div><button type="button" class="button secondary" id="document-back">Back to letters and\
 bills</button>`;
    context.panel
      .querySelector('#document-back')
      .addEventListener('click', () => renderArchive(context));
    context.panel
      .querySelector('#document-file')
      .addEventListener('change', event => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) busy(context, () => readFile(context, file));
      });
  }
  async function readFile(context, file) {
    context.cancelRead?.();
    let stopped = false, task, renderTask, timer, rejectStop;
    const pages = [];
    const destroy = () => {
      if (!task) return;
      const loading = task; task = null;
      // Cleanup must not keep a cancelled or timed-out read waiting.
      try { void Promise.resolve(loading.destroy()).catch(() => {}); } catch {}
    };
    const stop = (message = 'The document read was cancelled.') => {
      if (stopped) return;
      stopped = true;
      rejectStop(new Error(message));
      try { renderTask?.cancel(); } catch {}
      destroy();
    };
    const interrupted = new Promise((_, reject) => { rejectStop = reject; });
    context.cancelRead = stop;
    const ready = () => !stopped && context.cancelRead === stop && current(context);
    timer = setTimeout(() => stop('The document took too long to open. Try a smaller file.'), 15000);
    context.scheduleSuggestion = null;
    context.billFactSuggestions = null;
    for (const page of context.pages) page.bitmap?.close?.();
    context.pages = [];
    context.id = crypto.randomUUID();
    context.panel.querySelector('#document-pages').replaceChildren();
    context.panel.querySelector('#document-metadata').replaceChildren();
    context.panel.querySelector('#document-metadata').hidden = true;
    context.sourceKind = null;
    let sourceKind;
    const read = async () => {
      if (file.size > 12 * 1024 * 1024)
        throw new Error('Choose a document smaller than 12 MB.');
      if (file.type === 'application/pdf') {
        const pdfjs = await import('./vendor/pdf.mjs');
        if (!ready()) return;
        const data = new Uint8Array(await file.arrayBuffer());
        if (!ready()) return;
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          './vendor/pdf.worker.mjs',
          import.meta.url
        ).href;
        task = pdfjs.getDocument({
          data,
          isEvalSupported: false,
          useWasm: false,
          useSystemFonts: true,
          disableFontFace: true,
          enableXfa: false,
          disableAutoFetch: true,
          disableRange: true,
          disableStream: true
        });
        const pdf = await task.promise;
        if (!ready()) return;
        if (!Number.isInteger(pdf.numPages) || pdf.numPages < 1 || pdf.numPages > DOCUMENT_MAX_PAGES)
          throw new Error(`Choose a PDF of at most ${DOCUMENT_MAX_PAGES} pages.`);
        sourceKind = 'pdf';
        for (let number = 1; number <= pdf.numPages; number++) {
          const page = await pdf.getPage(number);
          if (!ready()) { page.cleanup(); return; }
          try {
            const base = page.getViewport({scale: 1}),
              scale = Math.min(1.8, 1600 / base.width, 2200 / base.height),
              viewport = page.getViewport({scale});
            const canvas = document.createElement('canvas');
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            renderTask = page.render({
              canvasContext: canvas.getContext('2d'),
              viewport,
              annotationMode: pdfjs.AnnotationMode.DISABLE
            });
            await renderTask.promise;
            renderTask = null;
            if (!ready()) return;
            const bitmap = await createImageBitmap(canvas);
            if (!ready()) { bitmap.close(); return; }
            pages.push({bitmap, width: canvas.width, height: canvas.height, rectangles: [], reviewed: false});
          } finally { page.cleanup(); }
        }
      } else if (['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
        const bitmap = await createImageBitmap(file);
        if (!ready()) { bitmap.close(); return; }
        const scale = Math.min(1, 1600 / bitmap.width, 2200 / bitmap.height);
        sourceKind = 'image';
        pages.push({bitmap, width: Math.max(1, Math.round(bitmap.width * scale)),
          height: Math.max(1, Math.round(bitmap.height * scale)), rectangles: [], reviewed: false});
      } else throw new Error('Use a PNG, JPEG, WebP image or PDF. Other file types are not opened.');
    };
    try {
      await Promise.race([read(), interrupted]);
      if (ready()) {
        context.pages = pages; context.sourceKind = sourceKind;
        renderPages(context);
        renderMetadata(context);
        error(context, '');
      } else for (const page of pages) page.bitmap.close();
    } catch (failure) {
      for (const page of pages) page.bitmap.close();
      if (context.cancelRead === stop) {
        context.pages = [];
        context.sourceKind = null;
        if (current(context)) {
          context.panel.querySelector('#document-pages').replaceChildren();
          context.panel.querySelector('#document-metadata').replaceChildren();
          context.panel.querySelector('#document-metadata').hidden = true;
        }
      }
      throw new Error(
        `${failure.message || 'This document could not be opened.'} No pages from this attempt are ready to save. Choose the file again or try another copy.`
      );
    } finally {
      stopped = true;
      clearTimeout(timer);
      destroy();
      if (context.cancelRead === stop) delete context.cancelRead;
    }
  }
  function paint(page, canvas) {
    canvas.width = page.width;
    canvas.height = page.height;
    const surface = canvas.getContext('2d');
    surface.fillStyle = '#fff';
    surface.fillRect(0, 0, page.width, page.height);
    surface.drawImage(page.bitmap, 0, 0, page.width, page.height);
    surface.fillStyle = '#000';
    for (const rect of page.rectangles)
      surface.fillRect(rect.x, rect.y, rect.width, rect.height);
  }
  function clearSuggestions(context) {
    context.scheduleSuggestion = null;
    context.billFactSuggestions = null;
    const form = context.panel.querySelector('#document-form');
    if (form?.elements?.printedCosts) form.elements.printedCosts.value = '';
    if (form?.elements?.costsReviewed)
      form.elements.costsReviewed.checked = false;
    if (form?.elements?.factsReviewed)
      form.elements.factsReviewed.checked = false;
    context.panel.querySelector('#document-suggestions')?.replaceChildren();
    const checked = context.panel.querySelector('#document-ai-consent');
    if (checked) checked.checked = false;
  }
  function captureReviewedPages(context) {
    if (!context.pages.length || context.pages.some(page => !page.reviewed))
      throw new Error('Review and confirm every redacted page first.');
    return context.pages.map(page => {
      const canvas = document.createElement('canvas');
      paint(page, canvas);
      return {
        png: pngBase64(
          sanitiseRasterPng(pngBytes(canvas.toDataURL('image/png')))
        ),
        width: page.width,
        height: page.height,
        reviewed: true
      };
    });
  }
  function renderPages(context) {
    const node = context.panel.querySelector('#document-pages');
    node.innerHTML =
      '<h3>2. Hide private details on every page</h3><p data-document-review-progress role="status"></p>' +
      context.pages
        .map(
          (page, index) =>
            `<section class="card"><h3>Page ${escape(index + 1)}</h3><p>Drag over private content to cover it permanently in the saved copy. PDF annotations\
 and interactive form fields may not be rendered; check the result against your original.</p><p id="document-keyboard-help-${escape(index)}" class="form-hint">\
Keyboard: focus the page and use arrow keys to move the marker (hold Shift for small steps). Press Space to mark the first corner, move to the opposite corner,\
 then press Enter to hide that rectangle. Escape cancels the selection. Tab leaves the page.</p><canvas data-document-page="${escape(index)}" tabindex="0"\
 role="application" aria-label="Page ${escape(index + 1)} redaction editor" aria-describedby="document-keyboard-help-${escape(index)}\
 document-keyboard-status-${escape(index)}" style="max-width:100%;height:auto;touch-action:none;border:1px solid #aaa"></canvas><p\
 id="document-keyboard-status-${escape(index)}" role="status">No keyboard selection.</p><button type="button" class="button secondary"\
 data-document-undo="${escape(index)}">Undo last rectangle</button><label class="checkbox-field"><input type="checkbox"\
 data-document-reviewed="${escape(index)}"> I checked this entire page and covered all PINs, passwords, bank/payment details and unnecessary sensitive\
 information.</label></section>`
        )
        .join('');
    context.pages.forEach((page, index) => {
      const canvas = node.querySelector(`[data-document-page="${index}"]`),
        check = node.querySelector(`[data-document-reviewed="${index}"]`);
      paint(page, canvas);
      let start = null,
        anchor = null,
        cursor = {x: 0, y: 0};
      const status = node.querySelector(`#document-keyboard-status-${index}`);
      const commit = rect => {
        if (rect.width < 2 || rect.height < 2) return false;
        page.rectangles.push(rect);
        clearSuggestions(context);
        page.reviewed = false;
        check.checked = false;
        paint(page, canvas);
        updatePageReviewStatus(context);
        return true;
      };
      const rectangle = (first, last) => ({
        x: Math.min(first.x, last.x),
        y: Math.min(first.y, last.y),
        width: Math.abs(first.x - last.x),
        height: Math.abs(first.y - last.y)
      });
      const marker = () => {
        paint(page, canvas);
        const surface = canvas.getContext('2d');
        surface.strokeStyle = '#005fcc';
        surface.lineWidth = 2;
        surface.beginPath();
        surface.moveTo(cursor.x - 8, cursor.y);
        surface.lineTo(cursor.x + 8, cursor.y);
        surface.moveTo(cursor.x, cursor.y - 8);
        surface.lineTo(cursor.x, cursor.y + 8);
        surface.stroke();
        if (anchor) {
          const rect = rectangle(anchor, cursor);
          surface.strokeRect(rect.x, rect.y, rect.width, rect.height);
        }
        status.textContent = `Marker at ${Math.round(cursor.x)} across, ${Math.round(cursor.y)} down; page ${page.width} by ${page.height}.\
 ${anchor ? 'Selection started. Enter hides it; Escape cancels.' : 'Space starts a rectangle.'}`;
      };
      canvas.addEventListener('focus', () => {
        if (!context.busy) marker();
      });
      canvas.addEventListener('blur', () => {
        anchor = null;
        paint(page, canvas);
      });
      canvas.addEventListener('keydown', event => {
        if (
          ![
            'ArrowLeft',
            'ArrowRight',
            'ArrowUp',
            'ArrowDown',
            ' ',
            'Enter',
            'Escape'
          ].includes(event.key)
        )
          return;
        event.preventDefault();
        if (context.busy) return;
        const step = event.shiftKey
          ? 1
          : Math.max(1, Math.round(Math.min(page.width, page.height) / 50));
        if (event.key.startsWith('Arrow')) {
          cursor = {
            x: Math.max(
              0,
              Math.min(
                page.width,
                cursor.x +
                  (event.key === 'ArrowRight'
                    ? step
                    : event.key === 'ArrowLeft'
                      ? -step
                      : 0)
              )
            ),
            y: Math.max(
              0,
              Math.min(
                page.height,
                cursor.y +
                  (event.key === 'ArrowDown'
                    ? step
                    : event.key === 'ArrowUp'
                      ? -step
                      : 0)
              )
            )
          };
          marker();
        } else if (event.key === ' ') {
          anchor = {...cursor};
          marker();
        } else if (event.key === 'Escape') {
          anchor = null;
          paint(page, canvas);
          status.textContent =
            'Selection cancelled. Existing redactions are unchanged.';
        } else if (anchor) {
          const applied = commit(rectangle(anchor, cursor));
          anchor = null;
          status.textContent = applied
            ? 'Rectangle hidden. Check the page again before saving.'
            : 'Rectangle too small. Start again with Space and move to another corner.';
        }
      });
      const point = event => {
        const bounds = canvas.getBoundingClientRect();
        return {
          x: Math.max(
            0,
            Math.min(
              page.width,
              ((event.clientX - bounds.left) * page.width) / bounds.width
            )
          ),
          y: Math.max(
            0,
            Math.min(
              page.height,
              ((event.clientY - bounds.top) * page.height) / bounds.height
            )
          )
        };
      };
      canvas.addEventListener('pointerdown', event => {
        if (context.busy) return;
        anchor = null;
        start = point(event);
        canvas.setPointerCapture(event.pointerId);
      });
      canvas.addEventListener('pointerup', event => {
        if (!start || context.busy) return;
        const rect = rectangle(start, point(event));
        start = null;
        if (commit(rect))
          status.textContent =
            'Rectangle hidden. Check the page again before saving.';
      });
      canvas.addEventListener('pointercancel', () => {
        start = null;
      });
      check.addEventListener('change', () => {
        page.reviewed = check.checked;
        updatePageReviewStatus(context);
      });
      node
        .querySelector(`[data-document-undo="${index}"]`)
        .addEventListener('click', () => {
          anchor = null;
          page.rectangles.pop();
          status.textContent =
            'Last rectangle removed. Check the page again before saving.';
          clearSuggestions(context);
          page.reviewed = false;
          check.checked = false;
          paint(page, canvas);
          updatePageReviewStatus(context);
        });
    });
    updatePageReviewStatus(context);
  }
  function updatePageReviewStatus(context) {
    const reviewed = context.pages.filter(page => page.reviewed).length;
    context.panel.querySelector('[data-document-review-progress]').textContent =
      reviewed === context.pages.length
        ? `All ${reviewed} pages checked. Next, review the details below.`
        : `${reviewed} of ${context.pages.length} pages checked. Cover private details, then tick the confirmation under each page.`;
  }
  function renderMetadata(context) {
    const node = context.panel.querySelector('#document-metadata');
    node.hidden = false;
    const cases = getCases().filter(item => item.status !== 'Done');
    node.innerHTML = `<form id="document-form" class="form-grid"><section class="full-width"><h3>Optional: get help copying the details</h3><label\
 class="checkbox-field"><input id="document-ai-consent" type="checkbox"> For this document only, allow Councilo to send the reviewed redacted page images to\
 OpenAI to suggest fields, including visible names and property / postal addresses on bills. Suggestions may be wrong; I will review them. Original files are\
 not sent.</label><button type="button" class="button secondary" id="document-suggest">Suggest details from redacted pages</button><p class="form-hint">\
Optional, up to four pages. You can copy the fields yourself below without AI. Suggestions are not saved automatically.</p><div id="document-suggestions">\
</div></section><h3 class="full-width">3. Check the important details</h3><p class="full-width">Leave unclear fields blank. These are your transcribed facts,\
 not automated extraction. Do not enter a PIN, password, bank or health information.</p><label class="field">Document type<select name="documentType" required>\
<option value="">Choose the document type</option>${DOCUMENT_TYPES.map(
      type => `<option value="${escape(type)}">${escape(docLabels[type])}</option>\
`
    ).join(
      ''
    )}</select></label><label class="field">Council tax account reference (optional)<input name="accountReference" maxlength="30" autocomplete="off">\
</label><label class="field">Tax year (optional)<input name="taxYear" maxlength="9" placeholder="2026/2027"></label><label class="field">Date on document\
 (optional)<input name="noticeDate" type="date"></label><label class="field">Exact deadline on document (optional)<input name="deadline" type="date"></label>\
<label class="field">Hearing date on document (optional)<input name="hearingDate" type="date"></label><label class="field">Amount printed (£, optional)<input\
 name="total" inputmode="decimal"><span class="form-hint">This is not assumed to be your remaining balance.</span></label>\
<fieldset id="document-summons-costs" class="full-width" hidden>\
<legend>Printed summons costs</legend><label class="field">Costs printed separately (£, optional)<input name="printedCosts" inputmode="decimal" disabled>\
<span class="form-hint">Copy only the costs printed on this summons. Leave unknown costs blank. The printed amount above may already include them; Councilo\
 does not add or subtract these figures.</span></label><label class="checkbox-field"><input name="costsReviewed" type="checkbox" disabled> I checked the\
 separately printed costs, or left them unknown. These are not assumed to be additional charges.</label></fieldset><label class="field">Link to an\
 existing saved case (optional)<select name="caseId"><option value="">No case selected</option>${cases
   .map(
     item => `<option value="${escape(item.id)}">\
${escape(item.title)}</option>`
   )
   .join(
     ''
   )}</select></label><h3 class="full-width">4. Review and save</h3><p class="notice warning full-width">If this is a\
 summons, final notice or enforcement letter, act on its exact dates now. Saving a copy does not pause recovery or schedule a reminder.</p><label\
 class="checkbox-field full-width"><input name="factsReviewed" type="checkbox" required> I checked these details against the document; blank fields are\
 unknown.</label><label class="checkbox-field full-width"><input name="storageConsent" type="checkbox" required> Save only these redacted page images and\
 reviewed details on Councilo's encrypted server. The server can decrypt them for me.</label><div class="button-row full-width"><button type="submit"\
 class="button primary">Save reviewed redacted copy</button><button type="button" class="button secondary" id="document-refresh-index">Check saved copies\
 before retrying</button></div></form>`;
    const form = node.querySelector('#document-form');
    let previousType = form.elements.documentType.value;
    const syncCosts = () => {
      const type = form.elements.documentType.value;
      const summons = type === 'summons';
      node.querySelector('#document-summons-costs').hidden = !summons;
      form.elements.printedCosts.disabled = !summons;
      form.elements.costsReviewed.disabled = !summons;
      form.elements.costsReviewed.required = summons;
      if (!summons || type !== previousType) {
        form.elements.printedCosts.value = '';
        form.elements.costsReviewed.checked = false;
      }
      previousType = type;
    };
    syncCosts();
    form.elements.documentType.addEventListener('change', syncCosts);
    const scheduleFormSignature = () =>
      JSON.stringify(
        Object.keys(documentFieldLabels).map(key =>
          String(
            form.elements[key === 'totalPence' ? 'total' : key]?.value || ''
          )
        )
      );
    node.querySelector('#document-suggest').addEventListener('click', () =>
      busy(context, async () => {
        if (!node.querySelector('#document-ai-consent').checked)
          throw new Error(
            'Choose consent before sending redacted images to OpenAI, or copy the details yourself.'
          );
        const pages = captureReviewedPages(context);
        if (pages.length > 4)
          throw new Error(
            'AI suggestions support up to four pages. Copy these details manually.'
          );
        const result = await request(context, '/api/documents/suggest', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            council: context.council.id,
            pages,
            redactionConfirmed: true,
            aiConsent: true,
            billFactsConsent: true,
            identityScope: context.identityScope
          })
        });
        if (
          result.reviewRequired !== true ||
          !result.proposals ||
          !result.confidence
        )
          throw new Error(
            'No reviewable suggestions were returned. Copy the fields manually.'
          );
        context.billFactSuggestions =
          result.proposals.documentType === 'bill' && result.billFacts
            ? {
                billFacts: result.billFacts,
                billFactsConfidence: result.billFactsConfidence,
                accountReference: result.proposals.accountReference,
                taxYear: result.proposals.taxYear,
                pages: JSON.stringify(pages)
              }
            : null;
        const keys = Object.keys(documentFieldLabels),
          suggestions = node.querySelector('#document-suggestions');
        context.scheduleSuggestion =
          result.proposals.documentType === 'bill' &&
          validInstalmentProposals(result.instalments ?? null) &&
          result.instalments
            ? {
                rows: structuredClone(result.instalments),
                accountReference: result.proposals.accountReference,
                taxYear: result.proposals.taxYear,
                pages: JSON.stringify(pages),
                form: scheduleFormSignature()
              }
            : null;
        suggestions.innerHTML = `<p><strong>Proposals only — check every value against the page.</strong> “Uncertain” and missing values must not be treated as\
 facts.</p><table><thead><tr><th>Field</th><th>Suggestion</th><th>Confidence</th></tr></thead><tbody>${keys
   .map(
     key => `<tr><th>\
${escape(documentFieldLabels[key])}</th><td>${escape(
       result.proposals[key] === null
         ? 'Not\
 found'
         : key === 'totalPence'
           ? Number(result.proposals[key]) / 100
           : result.proposals[key]
     )}</td><td>${escape(result.confidence[key])}</td></tr>\
`
   )
   .join(
     ''
   )}</tbody></table><button type="button" class="button secondary" id="document-apply-suggestions">Copy suggestions into blank fields for\
 review</button><p id="document-suggestion-status" role="status"></p>`;
        suggestions
          .querySelector('#document-apply-suggestions')
          .addEventListener('click', () => {
            if (!current(context)) return;
            let count = 0;
            for (const key of keys) {
              const value = result.proposals[key],
                field = form.elements[key === 'totalPence' ? 'total' : key];
              if (
                value === null ||
                value === undefined ||
                !field ||
                String(field.value).trim()
              )
                continue;
              field.value =
                key === 'totalPence'
                  ? (Number(value) / 100).toFixed(2)
                  : String(value);
              count++;
            }
            syncCosts();
            form.elements.costsReviewed.checked = false;
            if (context.scheduleSuggestion)
              context.scheduleSuggestion.form = scheduleFormSignature();
            form.elements.factsReviewed.checked = false;
            suggestions.querySelector(
              '#document-suggestion-status'
            ).textContent =
              `${count} blank fields filled with suggestions. Your existing answers were kept. Check and correct every field, then confirm your review before\
 saving.`;
          });
        error(context, '');
      })
    );
    form.addEventListener('input', event => {
      if (event.target.name === 'documentType') syncCosts();
      if (
        !['factsReviewed', 'storageConsent', 'costsReviewed'].includes(
          event.target.name
        )
      ) {
        form.elements.costsReviewed.checked = false;
        form.elements.factsReviewed.checked = false;
        context.scheduleSuggestion = null;
        context.billFactSuggestions = null;
      }
    });
    node
      .querySelector('#document-refresh-index')
      .addEventListener('click', () =>
        busy(context, async () => {
          const result = await request(context);
          context.indexRevision = result.revision;
          context.documents = result.documents;
          error(
            context,
            'Saved copies checked. Review your document details before retrying.'
          );
        })
      );
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!form.reportValidity() || context.busy) return;
      const values = new FormData(form);
      busy(context, async () => {
        if (!context.pages.length || context.pages.some(page => !page.reviewed))
          throw new Error('Review and confirm every page after redacting it.');
        const metadata = Object.fromEntries(
          [
            'documentType',
            'accountReference',
            'taxYear',
            'noticeDate',
            'deadline',
            'hearingDate'
          ].map(key => [key, String(values.get(key) || '').trim()])
        );
        metadata.totalPence = moneyFromText(String(values.get('total') || ''));
        if (metadata.documentType === 'summons') {
          if (values.get('costsReviewed') !== 'on')
            throw new Error(
              'Check the separately printed summons costs, or confirm that they are unknown.'
            );
          metadata.printedCostsPence = moneyFromText(
            String(values.get('printedCosts') || '')
          );
          if (
            metadata.printedCostsPence !== null &&
            metadata.printedCostsPence < 0
          )
            throw new Error(
              'Printed summons costs must be zero or positive. Leave an unclear figure blank.'
            );
        }
        const pages = captureReviewedPages(context);
        const schedule =
          context.scheduleSuggestion?.accountReference ===
            metadata.accountReference &&
          context.scheduleSuggestion?.taxYear === metadata.taxYear &&
          context.scheduleSuggestion?.form === scheduleFormSignature() &&
          context.scheduleSuggestion.pages === JSON.stringify(pages)
            ? context.scheduleSuggestion.rows
            : null;
        const document = {
          id: context.id,
          council: context.council.id,
          metadata,
          caseId: String(values.get('caseId') || ''),
          sourceKind: context.sourceKind,
          redactionConfirmed: true,
          pages
        };
        if (!validDocumentInput(document))
          throw new Error(
            `Check the dates/year and page size. Redacted copies must fit within ${DOCUMENT_MAX_BYTES / 1024 / 1024} MB.`
          );
        const result = await request(context, '/api/documents', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            document,
            storageConsent: true,
            identityScope: context.identityScope,
            revision: context.indexRevision
          })
        });
        context.indexRevision = result.revision;
        context.documents = result.documents;
        for (const page of context.pages) page.bitmap?.close?.();
        context.pages = [];
        context.panel.querySelector('[data-document-content]').innerHTML =
          `<p>Your reviewed copy is saved in your encrypted Councilo storage. Your original was not uploaded.</p><p>Details were copied and reviewed by you. No\
 council submission or notification was created.</p><div class="button-row"><button type="button" class="button primary" id="document-saved-view">View saved\
 redacted copy</button>${
   result.document.metadata.documentType === 'bill'
     ? '<button type="button" class="button secondary" id="document-to-reading">Review\
 bill figures for my account</button>'
     : ''
 }<button type="button" class="button secondary" id="document-archive">Back to letters and bills</button></div>`;
        context.panel
          .querySelector('#document-saved-view')
          .addEventListener('click', () =>
            busy(context, () => viewDocument(context, result.document.id))
          );
        context.panel
          .querySelector('#document-to-reading')
          ?.addEventListener('click', () => onReviewedBill?.(result.document));
        context.panel
          .querySelector('#document-archive')
          .addEventListener('click', () => renderArchive(context));
        wireDocumentTasks(context, result.document);
        wireBillFacts(
          context,
          result.document,
          context.billFactSuggestions?.accountReference ===
            metadata.accountReference &&
            context.billFactSuggestions?.taxYear === metadata.taxYear &&
            context.billFactSuggestions.pages === JSON.stringify(pages)
            ? context.billFactSuggestions
            : null
        );
        wireBillSchedule(
          context,
          {...document, ...result.document, pages},
          schedule
        );
        error(context, '');
      });
    });
  }
  async function viewDocument(context, id) {
    const result = await request(
        context,
        `/api/documents?id=${encodeURIComponent(id)}`
      ),
      pending = result.pending,
      record = result.record || {...result.summary, pages: []};
    context.indexRevision = result.indexRevision;
    context.panel.querySelector('[data-document-content]').innerHTML =
      `<h3>${escape(docLabels[record.metadata.documentType])}</h3>${
        pending
          ? '<p class="notice warning">Page storage was not completed. No readable page copy\
 is available. Remove this pending entry, then import the original again.</p>'
          : ''
      }<p>Reviewed ${escape(record.reviewedAt)} · ${escape(record.council)} ·\
 manually transcribed, not council-verified.</p><dl>${Object.entries(
   record.metadata
 )
   .map(
     ([key, value]) =>
       `<dt>${escape(documentMetadataLabels[key] || key)}</dt><dd>${escape(
         value === null || value === ''
           ? 'Not\
 recorded'
           : ['totalPence', 'printedCostsPence'].includes(key)
             ? '£' + (Number(value) / 100).toFixed(2)
             : key === 'documentType'
               ? docLabels[value]
               : value
       )}</dd>`
   )
   .join('')}</dl>${record.pages
   .map(
     (
       page,
       index
     ) => `<figure><img src="data:image/png;base64,${escape(page.png)}" alt="Saved redacted page ${escape(index + 1)}"\
 style="max-width:100%"><figcaption>Redacted page ${escape(index + 1)} <button type="button" class="button secondary" data-page-download="${escape(index)}">\
Download this redacted page</button></figcaption></figure>`
   )
   .join(
     ''
   )}<label class="checkbox-field"><input id="document-delete-consent" type="checkbox">\
 Permanently remove this redacted copy and its archive entry from Councilo. My source file on this device is unaffected.</label><button type="button"\
 class="button danger" id="document-delete">Delete redacted copy</button><button type="button" class="button secondary" id="document-archive">Back to letters\
 and bills</button>${
   !pending && record.metadata.documentType === 'bill'
     ? '<button type="button" class="button secondary" id="document-to-reading">Review bill\
 figures</button>'
     : ''
 }`;
    context.panel.querySelectorAll('[data-page-download]').forEach(button =>
      button.addEventListener('click', () => {
        const page = record.pages[Number(button.dataset.pageDownload)],
          link = document.createElement('a');
        link.href = `data:image/png;base64,${page.png}`;
        link.download = `borough-redacted-page-${Number(button.dataset.pageDownload) + 1}.png`;
        link.click();
      })
    );
    context.panel
      .querySelector('#document-archive')
      .addEventListener('click', () => renderArchive(context));
    context.panel
      .querySelector('#document-to-reading')
      ?.addEventListener('click', () => onReviewedBill?.(record));
    if (!pending) {
      wireDocumentTasks(context, record);
      wireBillSchedule(context, record);
      wireBillFacts(context, record, null, value => {
        result.revision = value.revision;
      });
    }
    context.panel
      .querySelector('#document-delete')
      .addEventListener('click', () =>
        busy(context, async () => {
          if (!context.panel.querySelector('#document-delete-consent').checked)
            throw new Error('Confirm deletion first, or keep this copy.');
          const removed = await request(
            context,
            `/api/documents?id=${encodeURIComponent(id)}`,
            {
              method: 'DELETE',
              headers: {'Content-Type': 'application/json'},
              body: JSON.stringify({
                identityScope: context.identityScope,
                revision: result.revision,
                indexRevision: result.indexRevision
              })
            }
          );
          context.documents = removed.documents;
          context.indexRevision = removed.revision;
          renderArchive(context);
          error(context, 'Redacted copy removed.');
        })
      );
  }
  function wireBillFacts(
    context,
    record,
    initialProposals = null,
    onSaved = () => {}
  ) {
    if (
      typeof reviewBillFacts !== 'function' ||
      record.metadata.documentType !== 'bill'
    )
      return;
    context.panel.querySelector('[data-document-content]').insertAdjacentHTML(
      'beforeend',
      '<section class="card"><h3>Use this bill to fill forms</h3><p>Check its printed names and addresses once. Then choose this bill from a moving, profile\
 or council-tax problem form instead of typing the details again.</p><button type="button" class="button secondary" data-document-bill-facts>Review names and\
 addresses for autofill</button><div data-document-bill-facts-editor></div></section>'
    );
    context.panel
      .querySelector('[data-document-bill-facts]')
      .addEventListener('click', () => {
        if (!current(context) || context.busy) return;
        if (context.billFactsEditor?.active) {
          error(
            context,
            'Your bill details editor is already open below. Your entries have been kept.'
          );
          return;
        }
        context.billFactsEditor?.clear();
        context.billFactsEditor = reviewBillFacts({
          container: context.panel.querySelector(
            '[data-document-bill-facts-editor]'
          ),
          documentId: record.id,
          councilId: record.council,
          identityScope: context.identityScope,
          isCurrent: () => current(context),
          initialProposals,
          onSaved: value => {
            if (current(context)) {
              onSaved(value);
              error(
                context,
                'Bill details saved for reuse. Open a form and choose Use a saved bill.'
              );
            }
          }
        });
      });
  }
  function scheduleRecordSignature(record) {
    return JSON.stringify({
      id: record.id,
      council: record.council,
      metadata: record.metadata,
      pages: record.pages,
      reviewedAt: record.reviewedAt
    });
  }
  function wireBillSchedule(context, record, initialProposals = null) {
    if (
      record.metadata.documentType !== 'bill' ||
      !Array.isArray(record.pages) ||
      !record.pages.length
    )
      return;
    const content = context.panel.querySelector('[data-document-content]');
    content.insertAdjacentHTML(
      'beforeend',
      `<section id="bill-schedule"><h3>Copy the instalment schedule</h3><p>Copy the dates and amounts printed on this bill, then check them before saving a\
 schedule. This does not identify which instalments were paid or turn on reminders.</p><label class="checkbox-field"><input id="bill-schedule-ai-consent"\
 type="checkbox"> For this bill only, send its reviewed redacted pages to OpenAI to suggest the schedule. I will compare every row with the bill.</label>\
<button type="button" class="button secondary" id="bill-schedule-extract">Suggest instalments from this bill</button><p class="form-hint">Up to four redacted\
 pages. No original PDF is sent. You can still enter the schedule manually using Review bill figures.</p><div id="bill-schedule-review"></div></section>`
    );
    const section = context.panel.querySelector('#bill-schedule');
    section
      .querySelector('#bill-schedule-extract')
      .addEventListener('click', () =>
        busy(context, async () => {
          if (!section.querySelector('#bill-schedule-ai-consent').checked)
            throw new Error(
              'Choose permission to send this reviewed redacted bill to OpenAI, or enter its schedule manually.'
            );
          if (record.pages.length > 4)
            throw new Error(
              'Suggestions support up to four pages. Use the manual bill review for this longer document.'
            );
          const fresh = await request(
            context,
            `/api/documents?id=${encodeURIComponent(record.id)}`
          );
          if (
            !fresh.record ||
            scheduleRecordSignature(fresh.record) !==
              scheduleRecordSignature(record)
          )
            throw new Error(
              'This archived bill changed or is unavailable. Reopen it before extracting a schedule.'
            );
          const result = await request(context, '/api/documents/suggest', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
              council: record.council,
              pages: record.pages,
              redactionConfirmed: true,
              aiConsent: true,
              identityScope: context.identityScope
            })
          });
          if (
            result.reviewRequired !== true ||
            result.proposals?.documentType !== 'bill' ||
            result.proposals.accountReference !==
              record.metadata.accountReference ||
            result.proposals.taxYear !== record.metadata.taxYear ||
            !validInstalmentProposals(result.instalments ?? null)
          )
            throw new Error(
              'No safe bill schedule was returned. Enter the printed dates and amounts manually.'
            );
          renderBillSchedule(
            context,
            record,
            result.instalments ?? null,
            section
          );
        })
      );
    if (initialProposals !== null && validInstalmentProposals(initialProposals))
      renderBillSchedule(context, record, initialProposals, section);
  }
  function renderBillSchedule(context, record, proposals, section) {
    const review = section.querySelector('#bill-schedule-review');
    if (!proposals) {
      review.innerHTML =
        '<p role="status">No complete, readable instalment schedule was found. Nothing was inferred. Use Review bill figures to copy dates from the bill\
 yourself.</p>';
      return;
    }
    review.innerHTML = `<h4>Review every proposed instalment</h4><p>Check the account and tax year: ${escape(
      record.metadata.accountReference ||
        'Not\
 recorded'
    )} · ${escape(record.metadata.taxYear || 'Not recorded')}. An older bill may contain dates that are already paid. These are scheduled dates only.</p>\
<div id="bill-schedule-rows">${proposals
      .map(
        (
          row,
          index
        ) => `<div class="form-grid" data-bill-row><label class="field">Instalment ${escape(index + 1)}\
 date<input type="date" data-bill-date value="${escape(row.date)}"></label><label class="field">Amount (£)<input inputmode="decimal" data-bill-amount\
 value="${escape((row.amountPence / 100).toFixed(2))}"></label><p>${
   row.confidence === 'uncertain'
     ? 'Uncertain — check and correct this row.'
     : 'Proposed from\
 print — still needs your review.'
 }</p><button type="button" class="button ghost" data-bill-remove>Remove row</button></div>`
      )
      .join('')}</div><label\
 class="checkbox-field"><input id="bill-schedule-confirm" type="checkbox"> I compared every date and amount with this bill and checked the account, tax year\
 and completeness of the schedule. These are not confirmed unpaid instalments.</label><button type="button" class="button primary" id="bill-schedule-use">\
Continue with this reviewed schedule</button>`;
    const rows = review.querySelector('#bill-schedule-rows'),
      confirmed = review.querySelector('#bill-schedule-confirm');
    rows.addEventListener('input', () => {
      confirmed.checked = false;
    });
    rows.addEventListener('click', event => {
      const remove = event.target.closest('[data-bill-remove]');
      if (remove && !context.busy) {
        remove.closest('[data-bill-row]').remove();
        confirmed.checked = false;
      }
    });
    review.querySelector('#bill-schedule-use').addEventListener('click', () =>
      busy(context, async () => {
        if (!confirmed.checked)
          throw new Error(
            'Compare every schedule row with the bill and confirm your review.'
          );
        const instalments = Array.from(
          rows.querySelectorAll('[data-bill-row]')
        ).map(row => ({
          date: row.querySelector('[data-bill-date]').value,
          amountPence: moneyFromText(
            row.querySelector('[data-bill-amount]').value
          )
        }));
        const reviewedSchedule = {
          version: 1,
          documentId: record.id,
          council: record.council,
          accountReference: record.metadata.accountReference,
          taxYear: record.metadata.taxYear,
          reviewedAt: record.reviewedAt,
          identityScope: context.identityScope,
          instalments
        };
        if (
          !validReviewedBillSchedule(
            reviewedSchedule,
            record,
            context.identityScope
          )
        )
          throw new Error(
            'Check the account reference, tax year and 1–24 distinct dates with positive amounts. No duplicate rows are merged.'
          );
        const signature = JSON.stringify(instalments),
          fresh = await request(
            context,
            `/api/documents?id=${encodeURIComponent(record.id)}`
          );
        if (
          !fresh.record ||
          scheduleRecordSignature(fresh.record) !==
            scheduleRecordSignature(record) ||
          !confirmed.checked ||
          signature !==
            JSON.stringify(
              Array.from(rows.querySelectorAll('[data-bill-row]')).map(row => ({
                date: row.querySelector('[data-bill-date]').value,
                amountPence: moneyFromText(
                  row.querySelector('[data-bill-amount]').value
                )
              }))
            )
        )
          throw new Error(
            'The bill or reviewed rows changed. Check them again before continuing.'
          );
        if (current(context)) onReviewedBill?.(fresh.record, reviewedSchedule);
      })
    );
  }
  function wireDocumentTasks(context, record) {
    if (typeof onSaveCase !== 'function') return;
    const type = record.metadata.documentType,
      urgent = ['reminder', 'final-notice', 'summons', 'enforcement'].includes(
        type
      );
    const purposes = [
      ...(record.caseId
        ? [['attach', 'Attach this copy to the selected case']]
        : []),
      ...(urgent && !record.caseId
        ? [['notice', 'Keep these notice dates and printed figures in a case']]
        : []),
      ...(type === 'bill' && record.metadata.accountReference
        ? [['first-bill', 'Use this first bill in my registration checklist']]
        : []),
      ...(['bill', 'confirmation'].includes(type)
        ? [['paperless', 'Link this as email-billing confirmation']]
        : [])
    ];
    if (!purposes.length) return;
    context.panel.querySelector('[data-document-content]').insertAdjacentHTML(
      'beforeend',
      `<section id="document-tasks"><h3>Use these reviewed details</h3><label class="checkbox-field"><input id="document-case-storage" type="checkbox"> I\
 agree to save the document reference, reviewed dates and printed figures in my encrypted Councilo workspace.</label>\
${
  purposes.some(([purpose]) => purpose === 'paperless')
    ? '<label class="checkbox-field"><input id="document-email-evidence" type="checkbox"> I received this\
 electronically and it is my first e-bill or a confirmation that email billing is active.</label>'
    : ''
}<div class="button-row">\
${purposes
  .map(
    ([
      purpose,
      label
    ]) => `<button class="button secondary" type="button" data-document-task="${escape(purpose)}">${escape(label)}</button>\
`
  )
  .join(
    ''
  )}</div><p class="form-hint">This records your reviewed evidence. Councilo does not independently verify council registration or email billing, and\
 saving a date does not turn on notifications.</p><p id="document-task-status" role="status"></p></section>`
    );
    context.panel.querySelectorAll('[data-document-task]').forEach(button =>
      button.addEventListener('click', () =>
        busy(context, async () => {
          const storageConsent = context.panel.querySelector(
              '#document-case-storage'
            ).checked,
            emailEvidenceConfirmed =
              context.panel.querySelector('#document-email-evidence')
                ?.checked === true,
            purpose = button.dataset.documentTask;
          if (!storageConsent)
            throw new Error(
              'Confirm encrypted workspace storage before keeping a case.'
            );
          if (purpose === 'paperless' && !emailEvidenceConfirmed)
            throw new Error(
              'Only link this as e-billing confirmation if you received it electronically and it confirms email billing.'
            );
          const saved = await onSaveCase(record, {
            purpose,
            storageConsent,
            emailEvidenceConfirmed
          });
          if (!saved)
            throw new Error(
              'The document is saved, but the case was not. Check workspace storage and try again.'
            );
          if (current(context)) {
            context.panel.querySelector('#document-task-status').textContent =
              'Reviewed evidence linked to your case. No council submission or notification was created.';
            error(context, '');
          }
        })
      )
    );
  }
  return {open, openDocument: open, openCapturedFile, reset};
}
