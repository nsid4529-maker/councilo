import {createLegacyMigration} from './legacy-migration.js';
import {escapeHTML as escape} from './model.js';
import {movingReportTracks} from './moving-model.js';
import {
  COMPLAINT_TRACKS,
  COMPLAINT_EVENT_KINDS,
  COMPLAINT_STAGES,
  CORRESPONDENCE_CHANNELS
} from './correspondence-model.js';

const legacyMoveLabels = {
  oldAccountReference: 'Council tax account reference for the address leaving',
  newAccountReference: 'Council tax account reference for the new address',
  oldAddress: 'Address leaving',
  newAddress: 'Address moving to',
  forwardingAddress: 'Forwarding address',
  oldPostcode: 'Old postcode',
  newPostcode: 'New postcode',
  fullName: 'Name',
  email: 'Email',
  phone: 'Telephone',
  otherAdults: 'Other adults or joint tenants',
  landlordName: 'Landlord name',
  landlordAddress: 'Landlord address',
  tenure: 'Housing arrangement',
  moveOutDate: 'Actual move-out date',
  moveInDate: 'Actual move-in date',
  oldTenancyEndDate: 'Old tenancy end date',
  newTenancyStartDate: 'New tenancy start date',
  oldOwnershipEndDate: 'Old ownership or sale end date',
  newOwnershipStartDate: 'New ownership or purchase start date'
};
const legacyCouncilName = id => (id === 'newham' ? 'Newham' : 'Southwark');
const legacyMoveFacts = details =>
  `<dl>${Object.entries(legacyMoveLabels)
    .map(
      ([key, label]) =>
        `<dt>${escape(label)}</dt><dd style="white-space:pre-wrap">${escape(details[key] || 'Not recorded')}</dd>`
    )
    .join('')}</dl>`;
export function renderLegacyMovingHistory(moves) {
  return moves
    .map(
      move =>
        `<details><summary>${move.fromCouncil === move.toCouncil ? 'Moving within\
 ' + legacyCouncilName(move.fromCouncil) : legacyCouncilName(move.fromCouncil) + ' to ' + legacyCouncilName(move.toCouncil)} ·\
 ${escape(move.details.moveOutDate || 'Move-out date unknown')} → ${escape(move.details.moveInDate || 'Move-in date unknown')}</summary><h4>Current saved\
 answers</h4><p>${move.reviewed ? 'These answers were marked reviewed by you.' : 'These current answers still need your review.'}</p>\
${legacyMoveFacts(move.details)}${Object.entries(
          movingReportTracks(move)
        )
          .map(
            ([side, track]) =>
              `<section><h4>${side === 'benefits' ? 'Separate Newham Benefits report' : side === 'outgoing' ? 'Leaving\
 ' + legacyCouncilName(move.fromCouncil) : 'Arriving in ' + legacyCouncilName(move.toCouncil)}</h4><p>Your next check date: ${escape(track.checkDate || 'Not\
 set')}</p>${track.entries.length ? track.entries.map(entry => `<details><summary>${escape({reported: 'Move reported by you', acknowledged: 'Council\
 acknowledgement recorded by you', 'correction-reported': 'Corrected details reported by you'}[entry.kind])} · ${escape(entry.recordedOn)}</summary><p>\
Reference: ${escape(entry.reference || 'Not recorded')}</p><p style="white-space:pre-wrap">${escape(entry.note || 'No extra note')}</p><h4>Answers recorded\
 with this event</h4>${legacyMoveFacts(entry.details)}</details>`).join('') : '<p>No council report or acknowledgement recorded.</p>'}</section>`
          )
          .join(
            ''
          )}<h4>Follow-up checks recorded by you</h4><dl><dt>Old council final bill received and reviewed</dt><dd>\
${move.followUps.finalBillReceived ? 'Yes' : 'Not recorded'}</dd><dt>New council first bill received and reviewed</dt><dd>\
${move.followUps.firstBillReceived ? 'Yes' : 'Not recorded'}</dd><dt>Email billing</dt><dd>${escape({'not-requested': 'Not requested', requested: 'Requested —\
 confirmation not recorded', confirmed: 'Confirmation received'}[move.followUps.emailBilling])}</dd><dt>Refund check</dt><dd>${escape({'not-checked': 'Not\
 checked — no credit assumed', 'check-needed': 'Check needed', 'not-needed': 'No follow-up needed, according to your\
 check'}[move.followUps.refundReview])}</dd><dt>Follow-up notes</dt><dd style="white-space:pre-wrap">${escape(move.followUps.notes || 'None')}</dd></dl>\
</details>`
    )
    .join('');
}

export function renderLegacyCaseHistory(records) {
  return records
    .map(
      ({council, case: item}) =>
        `<details><summary>${escape(legacyCouncilName(council))} · ${escape(item.title)}</summary><p>These are your recorded events, not independent proof of\
 sending, a recovery hold or a council decision.</p>${item.correspondence.entries.map(entry => `<details><summary>\
${entry.kind === 'correction' ? 'Correction' : 'Reply'} received ${escape(entry.receivedOn)} · ${escape(CORRESPONDENCE_CHANNELS[entry.channel])}</summary><p>\
Recorded ${escape(entry.recordedOn)}. Reference: ${escape(entry.reference || 'Not recorded')}.</p><p style="white-space:pre-wrap">${escape(entry.text)}</p>\
<details><summary>Outgoing draft snapshot — not proof of sending</summary><p style="white-space:pre-wrap">${escape(entry.outgoingDraft || 'No outgoing draft\
 recorded')}</p></details></details>`).join('')}${item.correspondence.complaint ? `<h4>${escape(COMPLAINT_TRACKS[item.correspondence.complaint.track])}</h4><p>\
Recipient: ${escape(item.correspondence.complaint.recipient)}</p>${item.correspondence.complaint.events.map(event => `<details><summary>\
${escape(COMPLAINT_EVENT_KINDS[event.kind])} · ${escape(event.date)} · ${escape(COMPLAINT_STAGES[event.stage])}</summary><p>Reference:\
 ${escape(event.reference || 'Not recorded')}. Promised response date: ${escape(event.promisedDate || 'Not recorded')}.</p><p style="white-space:pre-wrap">\
${escape(event.note)}</p></details>`).join('')}` : ''}<p>Personal next action: ${escape(item.correspondence.nextAction || 'Not recorded')}. Personal check\
 date: ${escape(item.correspondence.checkDate || 'Not set')}.</p></details>`
    )
    .join('');
}

export function initLegacyMigration({
  modal,
  workspaceStore,
  getWorkspace,
  onImported,
  onImportPending = () => {},
  setBusy = () => {},
  canOpen = () => true
}) {
  const migration = createLegacyMigration({
    getStorage: () => window.localStorage,
    workspaceStore,
    getWorkspace,
    onImported,
    onImportPending
  });
  let active = null;
  const current = context => active === context && context.panel?.isConnected;
  function reset() {
    active?.panel?.replaceChildren();
    active = null;
    migration.reset();
  }
  document.querySelector('#dialog').addEventListener('close', () => {
    if (!document.querySelector('#dialog').open) reset();
  });
  function download() {
    const raw = migration.original(),
      link = document.createElement('a');
    const url = URL.createObjectURL(
      new Blob([raw], {type: 'application/json;charset=utf-8'})
    );
    link.href = url;
    link.download = 'councilo-older-browser-original.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function open() {
    if (!canOpen()) return;
    reset();
    const context = {panel: null, busy: false};
    active = context;
    modal(
      'Review older browser records',
      `<div id="legacy-migration-panel"><p>Older Councilo versions kept a shared browser copy. It might belong to someone else who used this browser. Councilo\
 has not opened it.</p><p>Only continue if these records belong to you. Nothing will be imported or removed until you choose. Downloads are readable files\
 containing private details.</p><label class="checkbox-field"><input id="legacy-owner" type="checkbox"> These older browser records belong to me, and I want to\
 open them for review.</label><button class="button primary" type="button" id="legacy-review">Review older records</button><p id="legacy-error" role="alert">\
</p><div id="legacy-result"></div></div>`
    );
    context.panel = document.querySelector('#legacy-migration-panel');
    const error = message => {
      if (current(context))
        context.panel.querySelector('#legacy-error').textContent = message;
    };
    const showRecovery = () => {
      context.panel
        .querySelector('#legacy-result')
        .insertAdjacentHTML(
          'beforeend',
          `<hr><h3>Keep or remove the older browser copy</h3><p>Importing never deletes this copy. Download preserves its exact original bytes, including any\
 unsupported entries. Removal affects this browser copy only, not your saved Councilo workspace.</p><button class="button secondary" type="button"\
 id="legacy-download">Download unchanged original</button><label class="checkbox-field"><input id="legacy-clear-consent" type="checkbox"> I have kept any\
 backup I need and want to permanently remove the older copy from this browser.</label><button class="button danger" type="button" id="legacy-clear">Remove\
 older browser copy</button>`
        );
      context.panel
        .querySelector('#legacy-download')
        .addEventListener('click', () => {
          try {
            download();
          } catch (failure) {
            error(failure.message);
          }
        });
      context.panel
        .querySelector('#legacy-clear')
        .addEventListener('click', () => {
          try {
            migration.clear({
              confirmed: context.panel.querySelector('#legacy-clear-consent')
                .checked
            });
            context.panel.querySelector('#legacy-result').innerHTML =
              '<p>Older browser copy removed. Your saved Councilo workspace was not changed.</p>';
            error('');
          } catch (failure) {
            error(failure.message);
          }
        });
    };
    context.panel
      .querySelector('#legacy-review')
      .addEventListener('click', async () => {
        if (!current(context) || context.busy) return;
        const resultNode = context.panel.querySelector('#legacy-result');
        resultNode.replaceChildren();
        error('');
        context.busy = true;
        setBusy(true);
        try {
          const result = await migration.read({
            ownershipConfirmed:
              context.panel.querySelector('#legacy-owner').checked
          });
          if (!current(context)) return;
          if (result.empty) {
            resultNode.innerHTML =
              '<p>No older workspace was found in this browser. Nothing was changed.</p>';
            return;
          }
          resultNode.innerHTML = `<h3>Review before importing</h3><p>Destination: your currently signed-in Councilo workspace, ID ending <strong>\
${escape(result.identityScope.slice(-8))}</strong>. This is a workspace identifier, not a council account number. Check you are signed in to your own Councilo\
 account.</p><ul>${result.changes.map(change => `<li>${change.council === 'newham' ? 'Newham' : 'Southwark'}: ${escape(change.casesAdded)} new cases,\
 ${escape(change.paymentsAdded)} new manual payment entries, ${escape(change.ledgersAdded || 0)} new private flatmate ledgers, ${escape(change.duplicates)}\
 identical records already present.${change.profileImported ? ' Older household details will also be copied as shown below.' : ''}</li>`).join('')}</ul><p>\
Moving plans: ${escape(result.movingChanges.added)} new, ${escape(result.movingChanges.duplicates)} identical plans already present.</p>\
${result.historyMoves.length ? `<section><h4>Moving history needing separate review (${escape(result.historyMoves.length)})</h4><p>These plans already contain\
 edits or recorded reports. They may come from this open tab as well as the older copy. Importing preserves your recorded answers and dates; it does not verify\
 or send a council report.</p>${renderLegacyMovingHistory(result.historyMoves)}</section>` : ''}${result.historyCases.length ? `<section><h4>Reply and\
 complaint history needing review (${escape(result.historyCases.length)})</h4>${renderLegacyCaseHistory(result.historyCases)}</section>` : ''}<p>These are your\
 older manual records, not verified council balances or receipts. Existing records will not be overwritten.</p><details><summary>Inspect all older record\
 details</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">${escape(JSON.stringify(result.legacy, null, 2))}</pre></details>\
${result.conflicts.length ? `<div class="notice warning"><strong>Import blocked by conflicting records</strong><ul>${result.conflicts.map(conflict => `<li>\
${escape(conflict.council)}: ${escape(conflict.message)}</li>`).join('')}</ul><p>Download the original and compare the records. The app will not choose which\
 version is correct.</p></div>` : `<label class="checkbox-field"><input id="legacy-destination" type="checkbox"> I have reviewed these records and confirm this\
 is my signed-in Councilo workspace.</label><label class="checkbox-field"><input id="legacy-storage-consent" type="checkbox"> I agree to add these records to\
 this workspace's encrypted server storage. The server can decrypt them for me.</label>${result.historyMoves.length || result.historyCases.length ? '<label\
 class="checkbox-field"><input id="legacy-history-consent" type="checkbox"> I reviewed all listed moving, Benefits, reply and complaint histories, including\
 reports and corrections. They are my own historical records and I want to preserve them in this account. Councilo has not verified these council\
 events.</label>' : ''}<button class="button primary" type="button" id="legacy-import">Import reviewed records securely</button>`}`;
          context.panel
            .querySelector('#legacy-import')
            ?.addEventListener('click', async () => {
              if (!current(context) || context.busy) return;
              context.busy = true;
              setBusy(true);
              const controls = [
                ...context.panel.querySelectorAll('button,input')
              ];
              controls.forEach(control => {
                control.disabled = true;
              });
              try {
                await migration.commit({
                  storageConsent: context.panel.querySelector(
                    '#legacy-storage-consent'
                  ).checked,
                  recipientConfirmed: context.panel.querySelector(
                    '#legacy-destination'
                  ).checked,
                  historyConsent:
                    context.panel.querySelector('#legacy-history-consent')
                      ?.checked === true
                });
                if (current(context)) {
                  resultNode.innerHTML =
                    '<p>Reviewed records imported securely. The older browser copy remains unchanged until you explicitly remove it.</p>';
                  showRecovery();
                  error('');
                }
              } catch (failure) {
                error(failure.message);
              } finally {
                context.busy = false;
                setBusy(false);
                if (current(context))
                  controls.forEach(control => {
                    control.disabled = false;
                  });
              }
            });
          showRecovery();
        } catch (failure) {
          error(failure.message);
          try {
            migration.original();
            showRecovery();
          } catch {}
        } finally {
          context.busy = false;
          setBusy(false);
        }
      });
  }
  return {open, reset};
}
