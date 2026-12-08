import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const scope = (user='fixture-user-a') => createHash('sha256').update(user).digest('hex');
import { handleVault } from '../worker/vault.js';

class FakeR2 {
  objects = new Map();
  writes = [];
  serial = 0;
  async get(key) {
    const stored = this.objects.get(key);
    return stored ? { etag: stored.etag, size: Buffer.byteLength(stored.value), text: async () => stored.value } : null;
  }
  async put(key, value, options) {
    const previous = this.objects.get(key), condition = options.onlyIf;
    if (condition.etagDoesNotMatch === '*' && previous) return null;
    if (condition.etagMatches !== undefined && previous?.etag !== condition.etagMatches) return null;
    const etag = `revision-${++this.serial}`;
    this.objects.set(key, { value, etag });
    this.writes.push({ key, value, options });
    return { etag };
  }
}
const env = () => ({ VAULT_BUCKET: new FakeR2(), VAULT_ENCRYPTION_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64') });
const snapshot = () => ({
  council: 'newham', accountReference: 'TEST-ACCOUNT-001', taxYear: '2026/2027',
  currentYearBalancePence: 12345, allYearsBalancePence: 12545, arrearsPence: 200,
  nextPayment: { date: '2027-01-01', amountPence: 12345 },
  lastPayment: { date: '2026-12-01', amountPence: 12345 },
  instalments: [{ date: '2027-01-01', amountPence: 12345 }, { date: '2027-02-01', amountPence: 0 }],
  retrievedAt: new Date().toISOString(), source: 'newham-portal',
});
const payload = (revision = null,user='fixture-user-a') => ({ snapshot: snapshot(), storageConsent: true, revision, identityScope:scope(user) });
function request(method = 'GET', body, options = {}) {
  const headers = new Headers({ 'oai-authenticated-user-id': options.user || 'fixture-user-a' });
  if (options.user === null) headers.delete('oai-authenticated-user-id');
  if (body !== undefined) headers.set('content-type', 'application/json');
  if (method !== 'GET') headers.set('origin', 'https://borough.test');
  for (const [key, value] of Object.entries(options.headers || {})) value === null ? headers.delete(key) : headers.set(key, value);
  return new Request(`https://borough.test${options.path || '/api/council-snapshot?council=newham'}`, { method, headers, ...(body !== undefined ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) });
}
async function call(environment, method = 'GET', body, options = {}) {
  const response = await handleVault(request(method, body, options), environment);
  return { response, data: await response.json() };
}

test('snapshot authenticates, requires configured encryption and stays uncached', async () => {
  const environment = env();
  assert.equal((await call(environment, 'GET', undefined, { user: null })).response.status, 401);
  for (const broken of [{}, { VAULT_BUCKET: environment.VAULT_BUCKET }, { ...environment, VAULT_ENCRYPTION_KEY: 'invalid' }]) assert.equal((await call(broken)).response.status, 503);
  const result = await call(environment);
  assert.deepEqual(result.data, { record: null, history:[], revision: null, identityScope:scope() });
  assert.equal(result.response.headers.get('cache-control'), 'no-store, private');
  assert.equal(result.response.headers.get('access-control-allow-origin'), null);
  assert.equal((await call(environment, 'POST', {})).response.status, 405);
});

test('saved snapshot has a server timestamp and is encrypted separately from profile and other users/councils', async () => {
  const environment = env(), body = payload();
  const before = Date.now(), saved = await call(environment, 'PUT', body);
  assert.equal(saved.response.status, 200);
  const { savedAt, ...record } = saved.data.record;
  assert.deepEqual(record, body.snapshot);
  assert(Date.parse(savedAt) >= before && Date.parse(savedAt) <= Date.now());
  assert.deepEqual((await call(environment)).data, saved.data);
  const [key, stored] = [...environment.VAULT_BUCKET.objects][0];
  assert.match(key, /^council-snapshot\/newham\/[a-f0-9]{64}$/);
  for (const secret of ['fixture-user-a', 'TEST-ACCOUNT-001', 'currentYearBalancePence']) assert(!stored.value.includes(secret));
  assert.equal(Buffer.from(JSON.parse(stored.value).iv, 'base64').length, 12);
  assert.deepEqual(environment.VAULT_BUCKET.writes[0].options.httpMetadata, { contentType: 'application/octet-stream', cacheControl: 'no-store' });
  for (const options of [{ user: 'fixture-user-b' }, { path: '/api/council-snapshot?council=southwark' }, { path: '/api/vault' }]) assert.deepEqual((await call(environment, 'GET', undefined, options)).data, { record: null, ...(options.path==='/api/vault'?{}:{history:[]}), revision: null, identityScope:scope(options.user||'fixture-user-a') });
});

test('authenticated encryption binds snapshot ciphertext to user, council and namespace', async () => {
  const environment = env();
  const saved = await call(environment, 'PUT', payload());
  const keyA = [...environment.VAULT_BUCKET.objects.keys()][0];
  const first = environment.VAULT_BUCKET.objects.get(keyA).value;
  await call(environment, 'PUT', payload(saved.data.revision));
  const second = environment.VAULT_BUCKET.objects.get(keyA).value;
  assert.notEqual(JSON.parse(first).iv, JSON.parse(second).iv);
  await call(environment, 'PUT', payload(null,'fixture-user-b'), { user: 'fixture-user-b' });
  const keyB = [...environment.VAULT_BUCKET.objects.keys()].find(key => key !== keyA);
  environment.VAULT_BUCKET.objects.get(keyB).value = second;
  assert.equal((await call(environment, 'GET', undefined, { user: 'fixture-user-b' })).response.status, 500);
  environment.VAULT_BUCKET.objects.set(keyA.replace('/newham/', '/southwark/'), { value: second, etag: 'copy' });
  assert.equal((await call(environment, 'GET', undefined, { path: '/api/council-snapshot?council=southwark' })).response.status, 500);
  environment.VAULT_BUCKET.objects.set(keyA.replace('council-snapshot/newham/', 'vault/'), { value: second, etag: 'copy' });
  assert.equal((await call(environment, 'GET', undefined, { path: '/api/vault' })).response.status, 500);
  const envelope = JSON.parse(second), bytes = Buffer.from(envelope.ciphertext, 'base64');
  bytes[0] ^= 1; envelope.ciphertext = bytes.toString('base64');
  environment.VAULT_BUCKET.objects.get(keyA).value = JSON.stringify(envelope);
  assert.deepEqual((await call(environment)).data, { error: 'Secure storage request failed.' });
});

test('snapshot consent is separate and MCP remains profile-only', async () => {
  const environment = env();
  const profile = { accounts: { newham: { firstName: 'Fixture' } }, consent: { storage: true, agentRead: true, version: '2026-12-03' }, revision: null, identityScope:scope() };
  await call(environment, 'PUT', profile, { path: '/api/vault' });
  const unconsented = payload(); unconsented.storageConsent = false;
  assert.equal((await call(environment, 'PUT', unconsented)).response.status, 400);
  const saved = await call(environment, 'PUT', payload());
  const mcp = await call(environment, 'POST', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'read_saved_council_details', arguments: { council: 'newham' } } }, { path: '/mcp' });
  assert.deepEqual(JSON.parse(mcp.data.result.content[0].text).details, profile.accounts.newham);
  assert(!JSON.stringify(mcp.data).includes('currentYearBalancePence'));
  await call(environment, 'DELETE', { revision: saved.data.revision, identityScope:scope() });
  assert.deepEqual((await call(environment, 'GET', undefined, { path: '/api/vault' })).data.record.accounts, profile.accounts);
});

test('only the exact bounded snapshot contract is accepted', async () => {
  const environment = env();
  const mutations = [
    b => { b.password = 'never-store'; }, b => { delete b.storageConsent; }, b => { b.storageConsent = 'true'; }, b => { b.revision = '*'; }, b => { delete b.revision; },
    b => { b.snapshot.savedAt = new Date().toISOString(); }, b => { b.snapshot.userId = 'other'; }, b => { b.snapshot.pin = '1234'; }, b => { b.snapshot = []; },
    b => { b.snapshot.council = 'southwark'; }, b => { b.snapshot.source = 'user'; }, b => { b.snapshot.accountReference = ''; }, b => { b.snapshot.accountReference = ' '; },
    b => { b.snapshot.accountReference = 'a'.repeat(31); }, b => { b.snapshot.accountReference = 'a\n'; }, b => { b.snapshot.accountReference = 123; },
    b => { b.snapshot.taxYear = '2026/28'; }, b => { b.snapshot.taxYear = '2026/2028'; }, b => { b.snapshot.taxYear = '2026/2026'; },
    b => { b.snapshot.currentYearBalancePence = '123'; }, b => { b.snapshot.currentYearBalancePence = 0.5; }, b => { b.snapshot.currentYearBalancePence = 1e9 + 1; },
    b => { b.snapshot.allYearsBalancePence = -1e9 - 1; }, b => { b.snapshot.arrearsPence = 'unknown'; },
    b => { b.snapshot.nextPayment.amountPence = -1; }, b => { b.snapshot.lastPayment.amountPence = 1e9 + 1; }, b => { b.snapshot.nextPayment.date = '2027-02-29'; },
    b => { b.snapshot.lastPayment.date = '01/12/2026'; }, b => { b.snapshot.nextPayment.extra = true; }, b => { b.snapshot.lastPayment = {}; },
    b => { b.snapshot.instalments[0].date = '2027-1-1'; }, b => { b.snapshot.instalments[0].amountPence = -1; }, b => { b.snapshot.instalments.push(b.snapshot.instalments[0]); },
    b => { b.snapshot.instalments.reverse(); }, b => { b.snapshot.instalments = Array.from({ length: 25 }, () => ({ date: '2027-01-01', amountPence: 0 })); }, b => { b.snapshot.instalments = null; },
    b => { b.snapshot.retrievedAt = '2026-02-30T00:00:00.000Z'; }, b => { b.snapshot.retrievedAt = '2026-12-03'; }, b => { b.snapshot.retrievedAt = new Date(Date.now() + 6 * 60 * 1000).toISOString(); },
  ];
  for (const mutate of mutations) {
    const body = payload(); mutate(body);
    assert.equal((await call(environment, 'PUT', body)).response.status, 400, mutate.toString());
  }
  for (const key of Object.keys(snapshot())) {
    const body = payload(); delete body.snapshot[key];
    assert.equal((await call(environment, 'PUT', body)).response.status, 400, `missing ${key}`);
  }
  assert.equal(environment.VAULT_BUCKET.objects.size, 0);
  assert.equal((await call(environment, 'PUT', '{bad json')).response.status, 400);
});

test('zero and signed balances, unavailable payments, leap days and full schedules remain valid', async () => {
  const body = payload();
  Object.assign(body.snapshot, { currentYearBalancePence: -1e9, allYearsBalancePence: 1e9, arrearsPence: -1, nextPayment: null, lastPayment: null, instalments: [] });
  assert.equal((await call(env(), 'PUT', body)).response.status, 200);
  body.snapshot.nextPayment = { date: '2028-02-29', amountPence: 0 };
  body.snapshot.lastPayment = { date: '2024-02-29', amountPence: 1e9 };
  body.snapshot.instalments = Array.from({ length: 24 }, (_, index) => ({ date: `2028-01-${String(index + 1).padStart(2, '0')}`, amountPence: 0 }));
  body.snapshot.retrievedAt = new Date(Date.now() + 4 * 60 * 1000).toISOString();
  assert.equal((await call(env(), 'PUT', body)).response.status, 200);
});

test('query councils are exact and cross-council payloads are rejected', async () => {
  const environment = env();
  for (const path of ['/api/council-snapshot', '/api/council-snapshot?council=lambeth', '/api/council-snapshot?council=newham&council=newham', '/api/council-snapshot?council=newham&userId=other']) {
    assert.equal((await call(environment, 'GET', undefined, { path })).response.status, 400);
    assert.equal((await call(environment, 'PUT', payload(), { path })).response.status, 400);
  }
  assert.equal((await call(environment, 'PUT', payload(), { path: '/api/council-snapshot?council=southwark' })).response.status, 400);
  assert.equal(environment.VAULT_BUCKET.objects.size, 0);
});

test('snapshot mutations require same-origin JSON and reject oversized streams', async () => {
  const environment = env();
  for (const method of ['PUT', 'DELETE']) {
    const body = method === 'PUT' ? payload() : { revision: null, identityScope:scope() };
    for (const origin of [null, 'null', 'https://evil.test']) assert.equal((await call(environment, method, body, { headers: { origin } })).response.status, 403);
    assert.equal((await call(environment, method, body, { headers: { 'content-type': 'text/plain' } })).response.status, 415);
    assert.equal((await call(environment, method, body, { headers: { 'content-length': '20000' } })).response.status, 413);
  }
  let cancelled = false;
  const stream = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(9000)); controller.enqueue(new Uint8Array(9000)); }, cancel() { cancelled = true; } });
  const req = new Request('https://borough.test/api/council-snapshot?council=newham', { method: 'PUT', body: stream, duplex: 'half', headers: { origin: 'https://borough.test', 'content-type': 'application/json', 'oai-authenticated-user-id': 'fixture-user-a' } });
  assert.equal((await handleVault(req, environment)).status, 413);
  assert(cancelled);
  assert.equal(environment.VAULT_BUCKET.objects.size, 0);
});

test('CAS prevents competing creates, stale updates and post-deletion resurrection', async () => {
  const environment = env();
  const create = await Promise.all([call(environment, 'PUT', payload()), call(environment, 'PUT', payload())]);
  assert.deepEqual(create.map(x => x.response.status).sort(), [200, 409]);
  const first = create.find(x => x.response.status === 200);
  const update = await Promise.all([call(environment, 'PUT', payload(first.data.revision)), call(environment, 'PUT', payload(first.data.revision))]);
  assert.deepEqual(update.map(x => x.response.status).sort(), [200, 409]);
  const latest = update.find(x => x.response.status === 200);
  assert.equal((await call(environment, 'DELETE', { revision: first.data.revision, identityScope:scope() })).response.status, 409);
  for (const body of [{identityScope:scope()}, { revision: '*', identityScope:scope() }, { revision: latest.data.revision, extra: true, identityScope:scope() }]) assert.equal((await call(environment, 'DELETE', body)).response.status, 400);
  const deleted = await call(environment, 'DELETE', { revision: latest.data.revision, identityScope:scope() });
  assert.equal(deleted.data.removed, true);
  assert.notEqual(deleted.data.revision, latest.data.revision);
  assert.deepEqual((await call(environment)).data, { record: null, history:[], revision: deleted.data.revision, identityScope:scope() });
  for (const revision of [null, first.data.revision, latest.data.revision]) assert.equal((await call(environment, 'PUT', payload(revision))).response.status, 409);
  assert.equal((await call(environment, 'PUT', payload(deleted.data.revision))).response.status, 200);
  assert.equal(environment.VAULT_BUCKET.objects.size, 1);
});

test('unexpected storage failures are generic and cannot leak details', async () => {
  const environment = env();
  environment.VAULT_BUCKET.get = async () => { throw new Error('secret fixture-account-data'); };
  const result = await call(environment);
  assert.equal(result.response.status, 500);
  assert.deepEqual(result.data, { error: 'Secure storage request failed.' });
});

test('reading writes and deletion reject a missing or previous resident scope before storage',async()=>{
  const environment=env(),loadedA=await call(environment),loadedB=await call(environment,'GET',undefined,{user:'fixture-user-b'});
  assert.equal(loadedA.data.identityScope,scope());assert.equal(loadedB.data.identityScope,scope('fixture-user-b'));
  // Empty records in both accounts used to permit this stale first-save payload.
  const switched=await call(environment,'PUT',{...payload(),identityScope:loadedA.data.identityScope},{user:'fixture-user-b'});
  assert.equal(switched.response.status,409);assert.equal(switched.data.code,'IDENTITY_CHANGED');
  assert.equal(environment.VAULT_BUCKET.writes.length,0);
  const missing=payload();delete missing.identityScope;
  assert.equal((await call(environment,'PUT',missing)).response.status,409);
  const savedB=await call(environment,'PUT',payload(null,'fixture-user-b'),{user:'fixture-user-b'});
  const writes=environment.VAULT_BUCKET.writes.length;
  for(const identityScope of [undefined,loadedA.data.identityScope]){
    const response=await call(environment,'DELETE',{revision:savedB.data.revision,...(identityScope?{identityScope}:{})},{user:'fixture-user-b'});
    assert.equal(response.response.status,409);assert.equal(response.data.code,'IDENTITY_CHANGED');
  }
  assert.equal(environment.VAULT_BUCKET.writes.length,writes);
  assert.deepEqual((await call(environment,'GET',undefined,{user:'fixture-user-b'})).data.record,savedB.data.record);
});

test('Southwark reviewed manual readings use a separate encrypted council namespace',async()=>{
 const environment=env(),body=payload();body.snapshot.council='southwark';body.snapshot.source='southwark-portal';
 const result=await call(environment,'PUT',body,{path:'/api/council-snapshot?council=southwark'});
 assert.equal(result.response.status,200);assert.equal(result.data.record.council,'southwark');
 assert.equal((await call(environment)).data.record,null);
 assert([...environment.VAULT_BUCKET.objects.keys()][0].startsWith('council-snapshot/southwark/'));
});

test('account/year readings are retained atomically without adding historic balances to the current reading',async()=>{
 const environment=env(),first=await call(environment,'PUT',payload());
 const next=payload(first.data.revision);next.snapshot.taxYear='2027/2028';next.snapshot.allYearsBalancePence=36000;next.snapshot.lastPayment={date:'2026-12-01',amountPence:12000};
 const saved=await call(environment,'PUT',next);
 assert.equal(saved.response.status,200);assert.equal(saved.data.history.length,1);
 assert.deepEqual(saved.data.history[0],first.data.record);assert.equal(saved.data.record.allYearsBalancePence,36000);
 const update=payload(saved.data.revision);update.snapshot.taxYear='2027/2028';
 const updated=await call(environment,'PUT',update);assert.equal(updated.data.history.length,1);
 const stale=await call(environment,'PUT',next);assert.equal(stale.response.status,409);
 assert.deepEqual((await call(environment)).data,updated.data);
});

test('legacy encrypted single readings are read without dropping or rewriting their data',async()=>{
 const environment=env();const {context,configuredKey,writeRecord}=await import('../worker/vault.js');
 const original={...snapshot(),savedAt:new Date().toISOString()};
 const ctx=await context('fixture-user-a',environment,configuredKey(environment),'council-snapshot/newham');
 await writeRecord(ctx,original,null);const writes=environment.VAULT_BUCKET.writes.length;
 const loaded=await call(environment);assert.deepEqual(loaded.data.record,original);assert.deepEqual(loaded.data.history,[]);
 assert.equal(environment.VAULT_BUCKET.writes.length,writes);
});

test('full archive can prune one selected reading without deleting current or other years', async () => {
 const environment=env();let saved={data:{revision:null}};
 for(let year=2015;year<=2025;year++){
  const body=payload(saved.data.revision);body.snapshot.taxYear=`${year}/${year+1}`;
  saved=await call(environment,'PUT',body);assert.equal(saved.response.status,200);
 }
 assert.equal(saved.data.history.length,10);
 const next=payload(saved.data.revision);
 assert.equal((await call(environment,'PUT',next)).response.status,409);
 const target=saved.data.history[4],archivedReading={accountReference:target.accountReference,taxYear:target.taxYear};
 const removed=await call(environment,'DELETE',{revision:saved.data.revision,identityScope:scope(),archivedReading});
 assert.equal(removed.response.status,200);assert.equal(removed.data.removedArchive,true);
 assert.deepEqual(removed.data.record,saved.data.record);
 assert.deepEqual(removed.data.history,saved.data.history.filter(item=>item.taxYear!==target.taxYear));
 assert.deepEqual((await call(environment)).data.record,saved.data.record);
 next.revision=removed.data.revision;
 const fresh=await call(environment,'PUT',next);assert.equal(fresh.response.status,200);assert.equal(fresh.data.history.length,10);
 assert(!fresh.data.history.some(item=>item.taxYear===target.taxYear));
});

test('selective archive removal rejects stale, current, invalid and cross-resident selections without writes', async () => {
 const environment=env(),first=await call(environment,'PUT',payload());
 const next=payload(first.data.revision);next.snapshot.taxYear='2027/2028';
 const saved=await call(environment,'PUT',next);
 const archivedReading={accountReference:first.data.record.accountReference,taxYear:first.data.record.taxYear};
 const body={revision:saved.data.revision,identityScope:scope(),archivedReading};
 const writes=environment.VAULT_BUCKET.writes.length;
 for(const [candidate,options,status] of [
  [{...body,revision:first.data.revision},{},409],
  [{...body,archivedReading:{...archivedReading,taxYear:'2027/2028'}},{},409],
  [{...body,archivedReading:{...archivedReading,accountReference:'MISSING'}},{},409],
  [{...body,archivedReading:{...archivedReading,extra:true}},{},400],
  [{...body,extra:true},{},400],
  [{...body,archivedReading:null},{},400],
  [body,{user:'fixture-user-b'},409],
  [{...body,identityScope:scope('fixture-user-b')},{user:'fixture-user-b'},409],
  [body,{path:'/api/council-snapshot?council=southwark'},409]
 ]) assert.equal((await call(environment,'DELETE',candidate,options)).response.status,status);
 assert.equal(environment.VAULT_BUCKET.writes.length,writes);
 assert.deepEqual((await call(environment)).data,saved.data);
 const competing=await Promise.all([call(environment,'DELETE',body),call(environment,'DELETE',body)]);
 assert.deepEqual(competing.map(item=>item.response.status).sort(),[200,409]);
 assert.deepEqual((await call(environment)).data.record,saved.data.record);
});

test('a bill reading requires its own reviewed archived bill and unknown balances stay unknown',async()=>{
 const {handleDocuments}=await import('../worker/documents.js');
 const environment=env(),doc={id:crypto.randomUUID(),council:'southwark',metadata:{documentType:'bill',accountReference:'TEST-BILL',taxYear:'2026/2027',noticeDate:'2026-12-04',deadline:'',hearingDate:'',totalPence:36000},caseId:'',sourceKind:'pdf',redactionConfirmed:true,pages:[{png:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC',width:1,height:1,reviewed:true}]};
 const index=await(await handleDocuments(request('GET',undefined,{path:'/api/documents'}),environment)).json();
 const stored=await handleDocuments(request('POST',{document:doc,storageConsent:true,revision:index.revision,identityScope:index.identityScope},{path:'/api/documents'}),environment);
 assert.equal(stored.status,201);const source=(await stored.json()).document;
 const body=payload();Object.assign(body.snapshot,{council:'southwark',accountReference:'TEST-BILL',source:'reviewed-bill',currentYearBalancePence:null,allYearsBalancePence:null,arrearsPence:null,provenance:{documentId:doc.id,reviewedAt:source.reviewedAt,method:'reviewed-bill'}});
 const options={path:'/api/council-snapshot?council=southwark'};
 const saved=await call(environment,'PUT',body,options);assert.equal(saved.response.status,200);assert.equal(saved.data.record.allYearsBalancePence,null);assert.equal(saved.data.record.lastPayment.amountPence,12345);
 for(const mutate of [b=>{b.snapshot.provenance.documentId=crypto.randomUUID();},b=>{b.snapshot.accountReference='OTHER';},b=>{b.snapshot.taxYear='2025/2026';},b=>{b.snapshot.provenance.reviewedAt='2020-01-01T00:00:00.000Z';}]){
  const changed=structuredClone(body);changed.revision=saved.data.revision;mutate(changed);assert.equal((await call(environment,'PUT',changed,options)).response.status,400);
 }
 const other={...structuredClone(body),identityScope:scope('fixture-user-b')};assert.equal((await call(environment,'PUT',other,{...options,user:'fixture-user-b'})).response.status,400);
});
