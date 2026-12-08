import {readFile} from 'node:fs/promises';
import {SyntheticBucket} from '../tests/helpers/synthetic-bucket.js';
import {handleVault} from '../worker/vault.js';
import {handleWorkspace} from '../worker/workspace.js';
import {handleDocuments} from '../worker/documents.js';
import {freshState, today, addDays} from '../dist/model.js';
import {createMovingRecord, reviewMovingDetails, movingCaseUpdates} from '../dist/moving-model.js';

// This seed exists only in the local demo process; consent flags exercise real save validation.
export async function createDemoData(origin) {
  const userId = 'synthetic-local-demo-resident-' + crypto.randomUUID();
  const env = {
    VAULT_BUCKET: new SyntheticBucket(),
    VAULT_ENCRYPTION_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')
  };
  async function call(handler, path, method = 'GET', body) {
    const response = await handler(new Request(new URL(path, origin), {
      method,
      headers: {origin, 'content-type': 'application/json', 'oai-authenticated-user-id': userId},
      ...(body === undefined ? {} : {body: JSON.stringify(body)})
    }), env);
    const result = await response.json();
    if (!response.ok) throw new Error(`Synthetic demo seed failed: ${method} ${path} (${response.status}): ${result.error || 'invalid fixture'}`);
    return result;
  }
  const date = today(), workspace = freshState(false), accounts = {};
  for (const council of ['newham', 'southwark']) {
    const postcode = council === 'newham' ? 'E16 1AA' : 'SE1 1AA';
    accounts[council] = {
      fullName: 'Synthetic Alex', firstName: 'Synthetic', lastName: 'Alex',
      email: 'synthetic.alex@example.test', address: 'Flat 2, 10 Synthetic Street, London',
      postcode, accountReference: `SYNTHETIC-${council.toUpperCase()}-26`, tenure: 'tenant'
    };
    const account = workspace.accounts[council];
    account.profile = {adults: 2, tenure: 'tenant', referenceReady: true, paperless: 'Not requested'};
    account.cases = [
      ['pending-band', 'Synthetic new home waiting for a band',
        'Synthetic example: prepare a written enquiry; no council response or change to liability is assumed.'],
      ['query', 'Synthetic letter for a previous occupier',
        'Synthetic example: check the letter addressee and my own start dates. No other person’s account information is included.'],
      ['reminder', 'Synthetic reminder needing a response',
        'Synthetic example: prepare a response and check the dated notice. Nothing has been sent, paid or put on hold.']
    ].map(([type, title, notes], index) => ({
      id: `synthetic-${council}-${type}`, type, title, notes, status: 'Needs you',
      due: addDays(date, index + 3), checkDate: addDays(date, index + 3), dateKind: 'check',
      urgent: type === 'reminder', logs: []
    }));
    account.payments = [-12, 5, 35].map((offset, index) => ({
      id: `synthetic-${council}-payment-${index}`, date: addDays(date, offset),
      amount: 12300, paid: index === 0, year: '2026/27', note: 'Synthetic manual instalment example; no payment made by Councilo'
    }));
    account.ledgers = [{
      version: 1, id: crypto.randomUUID(), label: 'Synthetic household split', taxYear: '2026/27',
      sourceKind: 'estimate', sourceLabel: 'Synthetic estimate only', sourceDate: '', totalPence: 12300,
      agreementConfirmed: false, members: [{alias: 'A', sharePence: 6150}, {alias: 'B', sharePence: 6150}], entries: []
    }];
  }
  const move = reviewMovingDetails(createMovingRecord({
    id: crypto.randomUUID(), fromCouncil: 'newham', toCouncil: 'southwark',
    details: {
      fullName: 'Synthetic Alex', email: 'synthetic.alex@example.test', tenure: 'tenant',
      oldAddress: 'Flat 2, 10 Synthetic Street, London', oldPostcode: 'E16 1AA',
      newAddress: '20 Synthetic Example Road, London', newPostcode: 'SE1 1AA',
      oldAccountReference: accounts.newham.accountReference, newAccountReference: accounts.southwark.accountReference,
      moveOutDate: addDays(date, 7), moveInDate: addDays(date, 7)
    }
  }));
  move.followUps.notes = 'Synthetic reviewed preparation only. Neither council has been notified.';
  workspace.moves = [move];
  for (const update of movingCaseUpdates(move, workspace.accounts, {newham: {name: 'Newham'}, southwark: {name: 'Southwark'}})) {
    update.case.title = 'Synthetic: ' + update.case.title;
    update.case.notes = 'Synthetic example only.\n' + update.case.notes;
    workspace.accounts[update.councilId].cases.push(update.case);
  }
  const loaded = await call(handleWorkspace, '/api/workspace');
  await call(handleWorkspace, '/api/workspace', 'PUT', {
    workspace, storageConsent: true, identityScope: loaded.identityScope, revision: loaded.revision
  });
  const vault = await call(handleVault, '/api/vault');
  await call(handleVault, '/api/vault', 'PUT', {
    accounts, consent: {storage: true, agentRead: false, version: '2026-12-03'},
    identityScope: vault.identityScope, revision: vault.revision
  });
  for (const council of ['newham', 'southwark']) {
    const index = await call(handleDocuments, '/api/documents');
    const png = await readFile(new URL(`../tests/fixtures/synthetic-autofill-${council}.png`, import.meta.url));
    await call(handleDocuments, '/api/documents', 'POST', {
      identityScope: index.identityScope, revision: index.revision, storageConsent: true,
      document: {
        id: crypto.randomUUID(), council, caseId: '', sourceKind: 'image', redactionConfirmed: true,
        metadata: {documentType: 'bill', accountReference: accounts[council].accountReference,
          taxYear: '2026/2027', noticeDate: '2026-12-01', deadline: '', hearingDate: '', totalPence: 12300},
        pages: [{png: png.toString('base64'), width: 800, height: 1000, reviewed: true}],
        billFacts: {version: 1, reviewed: true,
          printedNames: [{name: 'Synthetic Alex', kind: 'individual'},
            {name: 'Synthetic Morgan and Riley', kind: 'joint-or-unclear'}, {name: 'Example Test Ltd', kind: 'organisation'}],
          propertyAddress: accounts[council].address, propertyPostcode: accounts[council].postcode,
          correspondenceAddress: 'Test PO Box 99, London', correspondencePostcode: 'SE1 2ZZ'}
      }
    });
  }
  return {env, userId};
}
