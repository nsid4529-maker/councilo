import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const scope = (user='user-a') => createHash('sha256').update(user).digest('hex');
import { handleVault, readHelperSession } from '../worker/vault.js';

class FakeR2 {
  objects = new Map();
  writes = [];
  serial = 0;
  async get(key) {
    const stored = this.objects.get(key);
    return stored ? { etag: stored.etag, size: Buffer.byteLength(stored.value), text: async () => stored.value } : null;
  }
  async put(key, value, options) {
    const previous = this.objects.get(key);
    const condition = options.onlyIf;
    if (condition.etagDoesNotMatch === '*' && previous) return null;
    if (condition.etagMatches !== undefined && previous?.etag !== condition.etagMatches) return null;
    const etag = `revision-${++this.serial}`;
    this.objects.set(key, { value, etag });
    this.writes.push({ key, value, options });
    return { etag };
  }
}
const env = () => ({ VAULT_BUCKET: new FakeR2(), VAULT_ENCRYPTION_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64') });
const details = () => ({ fullName: 'Test Resident', address: '10 Example Road', postcode: 'E16 1AA', accountReference: '612345678' });
const payload = (agentRead = false, revision = null,user='user-a') => ({ accounts: { newham: details() }, consent: { storage: true, agentRead, version: '2026-12-03' }, revision, identityScope:scope(user) });
function request(method = 'GET', body, options = {}) {
  const headers = new Headers({ 'oai-authenticated-user-id': options.user || 'user-a' });
  if (options.user === null) headers.delete('oai-authenticated-user-id');
  if (body !== undefined) headers.set('content-type', 'application/json');
  if (method !== 'GET') headers.set('origin', 'https://borough.test');
  for (const [key, value] of Object.entries(options.headers || {})) value === null ? headers.delete(key) : headers.set(key, value);
  return new Request(`https://borough.test${options.path || '/api/vault'}`, { method, headers, ...(body !== undefined ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) });
}
async function call(environment, method = 'GET', body, options = {}) {
  const response = await handleVault(request(method, body, options), environment);
  return { response, data: await response.json() };
}
const rpc = (method, params) => ({ jsonrpc: '2.0', id: 1, method, ...(params ? { params } : {}) });
const toolCall = council => rpc('tools/call', { name: 'read_saved_council_details', arguments: { council } });

test('vault authenticates and fails closed without a valid key or bucket', async () => {
  const environment = env();
  assert.equal((await call(environment, 'GET', undefined, { user: null })).response.status, 401);
  for (const broken of [{}, { VAULT_BUCKET: environment.VAULT_BUCKET }, { ...environment, VAULT_ENCRYPTION_KEY: 'invalid' }, { ...environment, VAULT_ENCRYPTION_KEY: Buffer.alloc(16).toString('base64') }]) {
    assert.equal((await call(broken)).response.status, 503);
  }
  const session = await call(environment, 'GET', undefined, { path: '/api/session', headers: { 'oai-authenticated-user-email': 'test@example.test' } });
  assert.deepEqual(session.data, { authenticated: true, storageAvailable: true, identityScope:scope(),profileRevision:null });
  const anonymous = await call(environment, 'GET', undefined, { path: '/api/session', user: null });
  assert.deepEqual(anonymous.data, { authenticated: false, storageAvailable: true,identityScope:null,profileRevision:null });
  assert.equal((await call({}, 'GET', undefined, { path: '/api/session' })).data.storageAvailable, false);
});

test('vault encrypts data, hides identity in keys and returns only the current user record', async () => {
  const environment = env();
  const saved = await call(environment, 'PUT', payload());
  assert.equal(saved.response.status, 200);
  assert.deepEqual(saved.data.record.accounts.newham, details());
  assert(saved.data.record.updatedAt);
  const [storedKey, stored] = [...environment.VAULT_BUCKET.objects][0];
  assert.match(storedKey, /^vault\/[a-f0-9]{64}$/);
  for (const value of ['user-a', 'Test Resident', 'Example Road', '612345678']) assert(!stored.value.includes(value));
  const encrypted = JSON.parse(stored.value);
  assert.equal(Buffer.from(encrypted.iv, 'base64').length, 12);
  assert.deepEqual((await call(environment)).data, saved.data);
  assert.deepEqual((await call(environment, 'GET', undefined, { user: 'user-b' })).data, { record: null, revision: null, identityScope:scope('user-b') });
  assert.equal(saved.response.headers.get('cache-control'), 'no-store, private');
  assert.equal(saved.response.headers.get('access-control-allow-origin'), null);
  assert.match(saved.response.headers.get('content-security-policy'), /default-src 'none'/);
});

test('random IVs and authenticated encryption reject tampering and cross-user ciphertext swaps', async () => {
  const environment = env();
  let saved = await call(environment, 'PUT', payload());
  const keyA = [...environment.VAULT_BUCKET.objects.keys()][0];
  const first = environment.VAULT_BUCKET.objects.get(keyA).value;
  saved = await call(environment, 'PUT', payload(false, saved.data.revision));
  const second = environment.VAULT_BUCKET.objects.get(keyA).value;
  assert.notEqual(JSON.parse(first).iv, JSON.parse(second).iv);
  assert.notEqual(JSON.parse(first).ciphertext, JSON.parse(second).ciphertext);
  await call(environment, 'PUT', payload(false,null,'user-b'), { user: 'user-b' });
  const keyB = [...environment.VAULT_BUCKET.objects.keys()].find(key => key !== keyA);
  environment.VAULT_BUCKET.objects.get(keyB).value = second;
  assert.equal((await call(environment, 'GET', undefined, { user: 'user-b' })).response.status, 500);
  const envelope = JSON.parse(second);
  const cipher = Buffer.from(envelope.ciphertext, 'base64');
  cipher[0] ^= 1;
  envelope.ciphertext = cipher.toString('base64');
  environment.VAULT_BUCKET.objects.get(keyA).value = JSON.stringify(envelope);
  assert.deepEqual((await call(environment)).data, { error: 'Secure storage request failed.' });
});

test('schema rejects unknown fields, credentials, unconsented storage and invalid revisions', async () => {
  const environment = env();
  const mutations = [
    body => { body.password = 'never-store'; },
    body => { body.accounts.newham.pin = '1234'; },
    body => { body.accounts.lambeth = details(); },
    body => { body.accounts.newham.fullName = 'a'.repeat(121); },
    body => { body.accounts.newham.address = 'a'.repeat(301); },
    body => { body.accounts.newham.postcode = 'a'.repeat(13); },
    body => { body.accounts.newham.accountReference = 'a'.repeat(31); },
    body => { body.accounts.newham.fullName = 123; },
    body => { body.accounts.newham.address = 'line\u0000break'; },
    body => { body.accounts.newham = null; },
    body => { body.accounts = []; },
    body => { body.consent.storage = false; },
    body => { body.consent.agentRead = 'yes'; },
    body => { body.consent.version = 'old'; },
    body => { body.revision = '*'; },
    body => { delete body.revision; },
  ];
  for (const mutate of mutations) {
    const body = payload(); mutate(body);
    assert.equal((await call(environment, 'PUT', body)).response.status, 400, mutate.toString());
  }
  assert.equal(environment.VAULT_BUCKET.objects.size, 0);
  assert.equal((await call(environment, 'PUT', '{invalid')).response.status, 400);
});

test('mutations reject CSRF and non-JSON without writing any data', async () => {
  const environment = env();
  for (const method of ['PUT', 'DELETE']) {
    const body = method === 'PUT' ? payload() : { revision: null, identityScope:scope() };
    for (const origin of [null, 'https://evil.test', 'null']) {
      assert.equal((await call(environment, method, body, { headers: { origin } })).response.status, 403);
    }
    assert.equal((await call(environment, method, body, { headers: { 'content-type': 'text/plain' } })).response.status, 415);
  }
  assert.equal(environment.VAULT_BUCKET.objects.size, 0);
});

test('16KB limit applies while streaming, even without a Content-Length header', async () => {
  const environment = env();
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array(9000)); controller.enqueue(new Uint8Array(9000)); },
    cancel() { cancelled = true; },
  });
  const req = new Request('https://borough.test/api/vault', {
    method: 'PUT', body: stream, duplex: 'half',
    headers: { origin: 'https://borough.test', 'content-type': 'application/json', 'oai-authenticated-user-id': 'user-a' },
  });
  assert.equal((await handleVault(req, environment)).status, 413);
  assert.equal(cancelled, true);
  assert.equal(environment.VAULT_BUCKET.objects.size, 0);
});

test('conditional writes protect initial creation and concurrent edits', async () => {
  const environment = env();
  const firstPair = await Promise.all([call(environment, 'PUT', payload()), call(environment, 'PUT', payload())]);
  assert.deepEqual(firstPair.map(result => result.response.status).sort(), [200, 409]);
  const saved = firstPair.find(result => result.response.status === 200);
  const updatePair = await Promise.all([
    call(environment, 'PUT', payload(true, saved.data.revision)),
    call(environment, 'PUT', payload(false, saved.data.revision)),
  ]);
  assert.deepEqual(updatePair.map(result => result.response.status).sort(), [200, 409]);
  assert.deepEqual(environment.VAULT_BUCKET.writes[0].options.onlyIf, { etagDoesNotMatch: '*' });
  assert.deepEqual(environment.VAULT_BUCKET.writes[1].options.onlyIf, { etagMatches: saved.data.revision });
});

test('MCP discovery is read-only and a call needs current explicit agent consent', async () => {
  const environment = env();
  const options = { path: '/mcp', headers: { origin: null } };
  const discover = await call(environment, 'POST', rpc('server/discover'), options);
  assert.deepEqual(discover.data.result.supportedVersions, ['2026-07-28']);
  const list = await call(environment, 'POST', rpc('tools/list'), options);
  assert.equal(list.data.result.tools.length, 1);
  assert.equal(list.data.result.tools[0].annotations.readOnlyHint, true);
  let saved = await call(environment, 'PUT', payload(false));
  assert.equal((await call(environment, 'POST', toolCall('newham'), options)).data.result.isError, true);
  saved = await call(environment, 'PUT', payload(true, saved.data.revision));
  const read = await call(environment, 'POST', toolCall('newham'), options);
  assert.deepEqual(JSON.parse(read.data.result.content[0].text).details, details());
  assert.equal((await call(environment, 'POST', toolCall('southwark'), options)).data.result.isError, true);
  assert.equal((await call(environment, 'POST', toolCall('newham'), { ...options, user: 'user-b' })).data.result.isError, true);
  await call(environment, 'PUT', payload(false, saved.data.revision));
  assert.equal((await call(environment, 'POST', toolCall('newham'), options)).data.result.isError, true);
});

test('MCP cannot select another user, mutate records or bypass authentication', async () => {
  const environment = env();
  const options = { path: '/mcp', headers: { origin: null } };
  assert.equal((await call(environment, 'POST', rpc('tools/list'), { ...options, user: null })).response.status, 401);
  const malicious = toolCall('newham'); malicious.params.arguments.userId = 'user-b';
  assert.equal((await call(environment, 'POST', malicious, options)).data.error.code, -32602);
  assert.equal((await call(environment, 'POST', toolCall('lambeth'), options)).data.error.code, -32602);
  assert.equal((await call(environment, 'POST', rpc('tools/call', { name: 'write_details', arguments: {} }), options)).data.error.code, -32602);
  assert.equal((await call(environment, 'POST', rpc('unknown'), options)).data.error.code, -32601);
  assert.equal((await call(environment, 'POST', [], options)).data.error.code, -32600);
  assert.equal((await call(environment, 'POST', toolCall('newham'), { path: '/mcp', headers: { origin: 'https://evil.test' } })).response.status, 403);
  assert.equal(environment.VAULT_BUCKET.objects.size, 0);
});

test('deletion atomically removes details, revokes agent access and prevents stale resurrection', async () => {
  const environment = env();
  const saved = await call(environment, 'PUT', payload(true));
  assert.equal((await call(environment, 'DELETE', { revision: 'old-revision', identityScope:scope() })).response.status, 409);
  const deleted = await call(environment, 'DELETE', { revision: saved.data.revision, identityScope:scope() });
  assert.equal(deleted.data.removed, true);
  assert.notEqual(deleted.data.revision, saved.data.revision);
  assert.deepEqual((await call(environment)).data, { record: null, revision: deleted.data.revision, identityScope:scope() });
  assert.equal((await call(environment, 'POST', toolCall('newham'), { path: '/mcp' })).data.result.isError, true);
  assert.equal((await call(environment, 'PUT', payload(true, saved.data.revision))).response.status, 409);
  assert.equal((await call(environment, 'PUT', payload(true))).response.status, 409);
  assert.equal((await call(environment, 'PUT', payload(false, deleted.data.revision))).response.status, 200);
  assert.equal(environment.VAULT_BUCKET.objects.size, 1, 'Deletion leaves only an encrypted revision tombstone');
});

test('unexpected backend errors never expose sensitive messages', async () => {
  const environment = env();
  environment.VAULT_BUCKET.get = async () => { throw Object.assign(new Error('secret accountReference 612345678'), { status: 500 }); };
  const result = await call(environment);
  assert.equal(result.response.status, 500);
  assert.deepEqual(result.data, { error: 'Secure storage request failed.' });
  const toolFailure = await call(environment, 'POST', toolCall('newham'), { path: '/mcp' });
  assert.equal(toolFailure.data.result.isError, true);
  assert.equal(toolFailure.data.result.content[0].text, 'Secure storage request failed. No details were returned.');
});

test('account profiles accept omitted and empty optional details while rejecting unknown fields', async () => {
  for (const account of [{}, {firstName:'Asha'}, {fullName:'',address:'',postcode:'',accountReference:'',firstName:'',lastName:'',email:'',dateOfBirth:''}]) {
    const environment=env();
    const body=payload();body.accounts.newham=account;
    const saved=await call(environment,'PUT',body);
    assert.equal(saved.response.status,200);
    assert.deepEqual((await call(environment)).data.record.accounts.newham,account);
  }
  for (const account of [{dateOfBirth:null},{firstName:'a'.repeat(121)},{lastName:'a'.repeat(121)},{email:'a'.repeat(255)},{password:''},{unrecognised:''}]) {
    const body=payload();body.accounts.newham=account;
    assert.equal((await call(env(),'PUT',body)).response.status,400);
  }
});

test('birth dates must be real canonical dates and cannot be in the future', async () => {
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  for(const dateOfBirth of ['', '2000-02-29', '2004-02-29', today]) {
    const body=payload();body.accounts.newham={dateOfBirth};
    assert.equal((await call(env(),'PUT',body)).response.status,200,dateOfBirth);
  }
  for(const dateOfBirth of ['1900-02-29','2001-02-29','2000-04-31','29/02/2000','2000-2-29','9999-12-31',' ']) {
    const body=payload();body.accounts.newham={dateOfBirth};
    assert.equal((await call(env(),'PUT',body)).response.status,400,dateOfBirth);
  }
});

test('consented agent reads return a partial profile without inventing missing details', async () => {
  const environment=env(),body=payload(true);
  body.accounts.newham={firstName:'Asha',dateOfBirth:''};
  await call(environment,'PUT',body);
  const result=await call(environment,'POST',toolCall('newham'),{path:'/mcp'});
  assert.deepEqual(JSON.parse(result.data.result.content[0].text).details,{firstName:'Asha',dateOfBirth:''});
});

test('optional tenure and telephone details remain explicit, bounded and compatible with old profiles', async () => {
  for(const account of [{tenure:'tenant',mobilePhone:'+44 (0)7700 900123',homePhone:'020 7946 0123 ext 12'}, {tenure:'owner'}, {tenure:'other'}, {tenure:'',mobilePhone:'',homePhone:''}]) {
    const body=payload();body.accounts.newham=account;
    const saved=await call(env(),'PUT',body);
    assert.equal(saved.response.status,200);
    assert.deepEqual(saved.data.record.accounts.newham,account);
  }
  for(const account of [{tenure:'renter'},{tenure:'Tenant'},{tenure:null},{mobilePhone:'1'.repeat(33)},{homePhone:'1'.repeat(33)},{homePhone:'020\n7946'},{mobilePhone:123}]) {
    const body=payload();body.accounts.newham=account;
    assert.equal((await call(env(),'PUT',body)).response.status,400);
  }
});

test('street addresses may contain line breaks without admitting other control characters', async () => {
  const body=payload();body.accounts.newham.address='Flat 2\n10 Example Road';
  const result=await call(env(),'PUT',body);
  assert.equal(result.response.status,200);assert.equal(result.data.record.accounts.newham.address,body.accounts.newham.address);
});

test('profile mutations bind to the loaded resident, including first-save account switches', async()=>{
  const environment=env(), a=await call(environment), b=await call(environment,'GET',undefined,{user:'user-b'});
  assert.equal(a.data.identityScope,scope('user-a'));assert.equal(b.data.identityScope,scope('user-b'));
  const fromA={...payload(),identityScope:a.data.identityScope};
  // The resident changed after opening an empty form: both revisions are null.
  const switched=await call(environment,'PUT',fromA,{user:'user-b'});
  assert.equal(switched.response.status,409);assert.equal(switched.data.code,'IDENTITY_CHANGED');
  assert.equal(environment.VAULT_BUCKET.writes.length,0);
  const missing={...payload()};delete missing.identityScope;
  for(const body of [missing,{...payload(),identityScope:''},{...payload(),identityScope:scope('user-b')}])assert.equal((await call(environment,'PUT',body)).response.status,409);
  const savedB=await call(environment,'PUT',payload(false,null,'user-b'),{user:'user-b'});
  const writes=environment.VAULT_BUCKET.writes.length;
  for(const identityScope of [undefined,scope('user-a')]){
    const removed=await call(environment,'DELETE',{revision:savedB.data.revision,...(identityScope?{identityScope}:{})},{user:'user-b'});
    assert.equal(removed.response.status,409);assert.equal(removed.data.code,'IDENTITY_CHANGED');
  }
  assert.equal(environment.VAULT_BUCKET.writes.length,writes);
  assert.deepEqual((await call(environment,'GET',undefined,{user:'user-b'})).data.record,savedB.data.record);
});

test('a late profile response from a cleared A panel cannot replace the B panel',async()=>{
  const {initVault}=await import('../dist/vault-ui.js');
  const previousDocument=globalThis.document,previousFetch=globalThis.fetch;
  let panel=null,sessionCalls=0,releaseA,requestStarted,currentScope=scope('user-a');
  const started=new Promise(resolve=>{requestStarted=resolve;});
  const pendingA=new Promise(resolve=>{releaseA=resolve;});
  const dialog={addEventListener(){}};
  const doc={addEventListener(){},querySelector(selector){return selector==='#dialog'?dialog:selector==='#vault-panel'?panel:null;}};
  globalThis.document=doc;
  globalThis.fetch=async path=>{
    if(path==='/api/session')return Response.json(++sessionCalls===1?{authenticated:true,storageAvailable:true,identityScope:scope('user-a')}:{authenticated:true,storageAvailable:false,identityScope:scope('user-b')});
    requestStarted();return pendingA;
  };
  try{
    const ui=initVault({modal(_title,html){const created={innerHTML:html,remove(){if(panel===created)panel=null;}};panel=created;},close(){},toast(){},getIdentityScope:()=>currentScope,council:()=>({id:'newham',name:'Newham'})});
    const a=ui.open();await started;
    ui.clear();currentScope=scope('user-b');await ui.open();const bPanel=panel,bContent=panel.innerHTML;
    releaseA(Response.json({record:null,revision:null,identityScope:scope('user-a')}));await a;
    assert.equal(panel,bPanel);assert.equal(panel.innerHTML,bContent);assert.match(bContent,/storage is not configured/);
  }finally{globalThis.document=previousDocument;globalThis.fetch=previousFetch;}
});


test('helper session returns caller scope and own revision metadata without profile records or email',async()=>{
 const env={VAULT_ENCRYPTION_KEY:Buffer.alloc(32,1).toString('base64'),VAULT_BUCKET:{get:async key=>{assert.equal(key,'vault/'+scope());return {etag:'synthetic-profile-rev',text:()=>{throw new Error('No profile contents should be read');}};},put:async()=>{}}};
 assert.deepEqual(await readHelperSession('user-a',env),{authenticated:true,storageAvailable:true,identityScope:scope(),profileRevision:'synthetic-profile-rev'});
 const manual=await readHelperSession('user-a',{});assert.equal(manual.identityScope,scope());assert.equal(manual.profileRevision,null);assert.equal(manual.storageAvailable,false);
});
