import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const scope=user=>createHash('sha256').update(user).digest('hex');
import { handlePlanner } from '../worker/planner.js';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';

const payload = () => ({ council: 'newham', task: 'moving', goal: 'Tell the council I moved.', facts: { fullName: 'Test Resident' }, fields: [{ id: 'f1', label: 'Full name', type: 'text' }], aiConsent: true,identityScope:scope('user-a'),profileRevision:null });
const plan = () => ({ mappings: [{ fieldId: 'f1', factKey: 'fullName' }], missing: [], reason: 'Mapped one confirmed fact.' });
const result = value => ({ status: 'completed', output: [{ type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: JSON.stringify(value) }] }] });
function request(body = payload(), changes = {}) {
  const headers = new Headers({ 'content-type': 'application/json', origin: 'https://borough.test', 'oai-authenticated-user-id': 'user-a' });
  for (const [key, value] of Object.entries(changes.headers || {})) value === null ? headers.delete(key) : headers.set(key, value);
  return new Request(`https://borough.test${changes.path || '/api/agent/plan'}`, { method: changes.method || 'POST', headers, ...(changes.method === 'GET' ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
}
const configured = { OPENAI_API_KEY: 'test-key-never-sent' };
const unexpected = async () => { throw new Error('Fetch must not run'); };
async function call(body = payload(), options = {}, fetchImpl = unexpected, env = {...syntheticEnvironment(),...configured}) {
  const response = await handlePlanner(request(body, options), env, fetchImpl);
  return { response, data: await response.json() };
}

test('planner uses a validated model override or the existing default before spending quota', async () => {
  for (const override of [undefined, 'synthetic-planner-2026.12']) {
    const env = {...syntheticEnvironment(), ...(override === undefined ? {} : {OPENAI_PLANNER_MODEL: override})};
    const {response} = await call(payload(), {}, async (_url, options) => {
      assert.equal(JSON.parse(options.body).model, override || 'gpt-6.2-astra');
      return Response.json(result(plan()));
    }, env);
    assert.equal(response.status, 200);
  }
  for (const override of ['', ' ', null, [], 3, 'https://other.test/model', 'model\nsecret', 'x'.repeat(129)]) {
    const env = {...syntheticEnvironment(), OPENAI_PLANNER_MODEL: override};
    assert.equal((await call(payload(), {}, unexpected, env)).response.status, 503);
    assert.equal(env.VAULT_BUCKET.objects.size, 0);
  }
});

test('planner restricts endpoint, method, Sites identity, same-origin and JSON', async () => {
  assert.equal(await handlePlanner(request(payload(), { path: '/other' }), configured, unexpected), null);
  assert.equal((await call(payload(), { method: 'GET' })).response.status, 405);
  assert.equal((await call(payload(), { headers: { 'oai-authenticated-user-id': null } })).response.status, 401);
  for (const origin of [null, 'null', 'https://evil.test']) assert.equal((await call(payload(), { headers: { origin } })).response.status, 403);
  assert.equal((await call(payload(), { headers: { 'content-type': 'text/plain' } })).response.status, 415);
  assert.equal((await call('{bad')).response.status, 400);
});

test('planner requires explicit consent and a configured key without a live request', async () => {
  for (const consent of [false, null, 'true']) {
    const body = payload(); body.aiConsent = consent;
    assert.equal((await call(body)).response.status, 400);
  }
  for (const env of [{}, { OPENAI_API_KEY: '' }, { OPENAI_API_KEY: ' ' }]) assert.equal((await call(payload(), {}, unexpected, env)).response.status, 503);
});

test('planner rejects unknown keys, URLs, credentials and unsupported field data before fetch', async () => {
  const mutations = [
    b => { b.userId = 'other'; }, b => { b.url = 'https://evil.test'; }, b => { b.council = 'lambeth'; }, b => { b.task = 'negotiate'; },
    b => { b.goal = 'x'.repeat(2001); }, b => { b.facts.fullName = 'x'.repeat(121); },
    b => { b.facts = []; }, b => { b.facts.password = 'secret'; }, b => { b.facts.bankAccount = '123'; }, b => { b.facts.healthCondition = 'private'; },
    b => { b.facts.userId = 'other'; }, b => { b.facts.extra = 'www.example.test'; }, b => { b.fields[0].label = 'Card number'; },
    b => { b.fields[0].label = 'National Insurance number'; }, b => { b.fields[0].label = 'Declaration'; },
    b => { b.fields[0].id = 'bank_account'; }, b => { b.fields[0].type = 'checkbox'; }, b => { b.fields[0].selector = '#name'; },
    b => { b.fields[0].options = ['x']; }, b => { b.fields.push({ ...b.fields[0] }); },
    b => { b.fields[0] = { id: 'f1', label: 'Council', type: 'select' }; },
    b => { b.fields[0] = { id: 'f1', label: 'Council', type: 'select', options: Array(51).fill('Newham') }; },
    b => { b.facts = Object.fromEntries(Array.from({ length: 31 }, (_, i) => [`fact${i}`, 'x'])); },
    b => { b.fields = Array.from({ length: 61 }, (_, i) => ({ id: `f${i}`, label: 'Name', type: 'text' })); },
  ];
  for (const mutate of mutations) {
    const body = payload(); mutate(body);
    assert.equal((await call(body)).response.status, 400, mutate.toString());
  }
});

test('planner enforces the request byte limit while streaming without Content-Length', async () => {
  let cancelled = false;
  const stream = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(17000)); c.enqueue(new Uint8Array(17000)); }, cancel() { cancelled = true; } });
  const req = new Request('https://borough.test/api/agent/plan', { method: 'POST', body: stream, duplex: 'half', headers: { origin: 'https://borough.test', 'content-type': 'application/json', 'oai-authenticated-user-id': 'user-a' } });
  assert.equal((await handlePlanner(req, configured, unexpected)).status, 413);
  assert.equal(cancelled, true);
  assert.equal((await call(payload(), { headers: { 'content-length': '32769' } })).response.status, 413);
});

test('valid plan uses strict structured output, no storage or user identity, and existing facts only', async () => {
  let calls = 0;
  const expected = plan();
  const response = await call(payload(), {}, async (url, options) => {
    calls++;
    assert.equal(url, 'https://api.openai.com/v1/responses');
    assert.equal(options.method, 'POST');
    assert(options.signal instanceof AbortSignal);
    const body = JSON.parse(options.body);
    assert.equal(body.model, 'gpt-6.2-astra');
    assert.equal(body.store, false);
    assert.equal(body.max_output_tokens, 1500);
    assert.equal(body.text.format.type, 'json_schema');
    assert.equal(body.text.format.strict, true);
    assert.equal(body.text.format.schema.additionalProperties, false);
    assert.equal(body.text.format.schema.properties.mappings.items.additionalProperties, false);
    assert(!options.body.includes('user-a'));
    assert(!options.body.includes('test-key-never-sent'));
    assert.match(body.instructions, /untrusted data/);
    return Response.json(result(expected));
  });
  assert.equal(calls, 1);
  assert.equal(response.response.status, 200);
  assert.deepEqual(response.data, {...expected,identityScope:scope('user-a'),profileRevision:null});
  assert.equal(response.response.headers.get('cache-control'), 'no-store, private');
  assert.equal(response.response.headers.get('access-control-allow-origin'), null);
});

test('output validation rejects invented facts, fields, duplicates, actions and value generation', async () => {
  const plans = [
    { ...plan(), mappings: [{ fieldId: 'f1', factKey: 'missing' }] },
    { ...plan(), mappings: [{ fieldId: 'unknown', factKey: 'fullName' }] },
    { ...plan(), mappings: [plan().mappings[0], plan().mappings[0]] },
    { ...plan(), mappings: [{ fieldId: 'f1', factKey: 'fullName', value: 'Invented' }] },
    { ...plan(), click: 'submit' }, { ...plan(), missing: [null] }, { ...plan(), reason: 'https://evil.test' },
  ];
  for (const invalid of plans) assert.equal((await call(payload(), {}, async () => Response.json(result(invalid)))).response.status, 502);
});

test('mapped values must already fit select, email, date and number fields', async () => {
  for (const [type, value, options] of [['select', 'Other', ['Newham']], ['email', 'bad-email'], ['date', '2026-02-30'], ['number', 'one']]) {
    const body = payload(); body.facts.fullName = value; body.fields[0] = { id: 'f1', label: 'Value', type, ...(options ? { options } : {}) };
    assert.equal((await call(body, {}, async () => Response.json(result(plan())))).response.status, 502);
  }
  const body = payload(); body.facts.fullName = 'Newham'; body.fields[0] = { id: 'f1', label: 'Council', type: 'select', options: ['Newham', 'Southwark'] };
  assert.equal((await call(body, {}, async () => Response.json(result(plan())))).response.status, 200);
});

test('resident messages allow 4000 characters and empty known facts cannot be mapped', async () => {
  const body = payload();
  body.facts.message = 'a\n'.repeat(2000);
  body.facts.accountReference = '612345678';
  body.facts.address = '10 Example Road\nLondon';
  body.facts.empty = '';
  assert.equal((await call(body, {}, async () => Response.json(result(plan())))).response.status, 200);
  body.facts.message += 'x';
  assert.equal((await call(body)).response.status, 400);
  body.facts.message = 'My own draft.';
  const emptyPlan = { ...plan(), mappings: [{ fieldId: 'f1', factKey: 'empty' }] };
  assert.equal((await call(body, {}, async () => Response.json(result(emptyPlan)))).response.status, 502);
});

test('URLs in a resident goal or message remain data and never become navigation', async () => {
  const body = payload();
  body.goal = 'Ask about the guidance at https://www.newham.gov.uk/council-tax';
  body.facts.message = 'I read https://www.newham.gov.uk/council-tax.\nPlease explain my bill.';
  body.fields = [{ id: 'message-field', label: 'Your message', type: 'textarea' }];
  const expected = { mappings: [{ fieldId: 'message-field', factKey: 'message' }], missing: [], reason: 'Mapped the resident draft.' };
  const response = await call(body, {}, async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const sent = JSON.parse(options.body);
    assert.deepEqual(JSON.parse(sent.input).facts, body.facts);
    assert.match(sent.instructions, /URLs in resident messages are text/);
    return Response.json(result(expected));
  });
  assert.equal(response.response.status, 200);
  assert.deepEqual(response.data, {...expected,identityScope:scope('user-a'),profileRevision:null});
  assert(!JSON.stringify(response.data).includes('https://'));
});

test('optional onboarding facts accept confirmed DOB and never invent an absent or skipped DOB', async () => {
  const body = payload();
  body.facts = { firstName: 'Test', lastName: 'Resident', email: 'test@example.test', dateOfBirth: '2000-02-29' };
  body.fields = [{ id: 'dob', label: 'Date of birth', type: 'date' }];
  const expected = { mappings: [{ fieldId: 'dob', factKey: 'dateOfBirth' }], missing: [], reason: 'Mapped a confirmed date of birth.' };
  assert.equal((await call(body, {}, async () => Response.json(result(expected)))).response.status, 200);
  for (const invalid of ['2001-02-29', '9999-01-01', '29/02/2000']) {
    body.facts.dateOfBirth = invalid;
    assert.equal((await call(body)).response.status, 400);
  }
  for (const skipped of ['', undefined]) {
    if (skipped === undefined) delete body.facts.dateOfBirth; else body.facts.dateOfBirth = skipped;
    assert.equal((await call(body, {}, async () => Response.json(result(expected)))).response.status, 502);
    const missing = { mappings: [], missing: ['dateOfBirth'], reason: 'Date of birth has not been supplied.' };
    assert.deepEqual((await call(body, {}, async () => Response.json(result(missing)))).data, {...missing,identityScope:scope('user-a'),profileRevision:null});
  }
  body.facts.moveDate = '2000-02-29';
  const inferred = { ...expected, mappings: [{ fieldId: 'dob', factKey: 'moveDate' }] };
  assert.equal((await call(body, {}, async () => Response.json(result(inferred)))).response.status, 502);
});

test('onboarding fact lengths match the account interface', async () => {
  for (const [key, limit] of Object.entries({ fullName: 120, firstName: 120, lastName: 120, email: 254, mobilePhone: 32, homePhone: 32, dateOfBirth: 10, address: 300, postcode: 12, accountReference: 30 })) {
    const body = payload(); body.facts[key] = 'x'.repeat(limit + 1);
    assert.equal((await call(body)).response.status, 400, key);
  }
});

test('telephone and tenure facts accept supplied values but never map skipped answers', async () => {
  const body = payload();
  body.facts = { mobilePhone: '+44 7700 900123', homePhone: '020 7946 0123', tenure: 'tenant' };
  body.fields = [{ id: 'mobile', label: 'Mobile phone', type: 'tel' }, { id: 'home', label: 'Home phone', type: 'tel' }, { id: 'tenure', label: 'Housing tenure', type: 'select', options: ['tenant', 'owner', 'other'] }];
  const expected = { mappings: [{ fieldId: 'mobile', factKey: 'mobilePhone' }, { fieldId: 'home', factKey: 'homePhone' }, { fieldId: 'tenure', factKey: 'tenure' }], missing: [], reason: 'Mapped confirmed contact and housing details.' };
  for (const tenure of ['tenant', 'owner', 'other']) {
    body.facts.tenure = tenure;
    assert.equal((await call(body, {}, async () => Response.json(result(expected)))).response.status, 200);
  }
  for (const tenure of ['landlord', 'Tenant', 'rent', false, null]) {
    body.facts.tenure = tenure;
    assert.equal((await call(body)).response.status, 400);
  }
  body.facts.tenure = '';
  assert.equal((await call(body, {}, async () => Response.json(result(expected)))).response.status, 502);
  const missing = { mappings: [], missing: ['tenure'], reason: 'Housing tenure has not been supplied.' };
  assert.equal((await call(body, {}, async () => Response.json(result(missing)))).response.status, 200);
  body.facts.tenure = 'tenant';
  for (const key of ['mobilePhone', 'homePhone']) {
    const copy = structuredClone(body); copy.facts[key] = '';
    assert.equal((await call(copy, {}, async () => Response.json(result(expected)))).response.status, 502);
  }
});

test('upstream failure, refusal, incomplete and malformed output return generic errors without secrets', async () => {
  const fetches = [
    async () => { throw new Error('secret test-key-never-sent'); },
    async () => new Response('secret test-key-never-sent', { status: 429 }),
    async () => new Response('malformed secret'),
    async () => Response.json({ ...result(plan()), status: 'incomplete' }),
    async () => Response.json({ status: 'completed', output: [{ type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'refusal', refusal: 'No' }] }] }),
    async () => Response.json({ status: 'completed', output: [] }),
    async () => Response.json({ status: 'completed', output: [{ type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'not JSON' }] }] }),
    async () => new Response('x'.repeat(65537)),
  ];
  for (const fetchImpl of fetches) {
    const { response, data } = await call(payload(), {}, fetchImpl);
    assert.equal(response.status, 502);
    assert.deepEqual(data, { error: 'The form planner could not return a safe plan. Try again later.' });
  }
});


test('planner binds caller identity before any AI request, including manually supplied facts',async()=>{
 let calls=0;const provider=async()=>{calls++;return Response.json(result(plan()));};
 const body=payload();body.identityScope=scope('user-b');const denied=await call(body,{},provider);assert.equal(denied.response.status,409);assert.equal(denied.data.code,'IDENTITY_CHANGED');assert.equal(calls,0);
 for(const key of ['identityScope','profileRevision']){const missing=payload();delete missing[key];assert.equal((await call(missing,{},provider)).response.status,400);}assert.equal(calls,0);
 assert.equal((await call(payload(),{},provider)).response.status,200);assert.equal(calls,1);
});

test('copied profile revision is checked without decrypting facts, and explicit one-task use does not require persistent agent consent',async()=>{
 let revision='profile-v1',calls=0;const env={...syntheticEnvironment(),...configured},bucket=env.VAULT_BUCKET,read=bucket.get.bind(bucket);bucket.get=async key=>key==='vault/'+scope('user-a')?{etag:revision,text:()=>{throw new Error('Profile contents must not be read');}}:read(key);
 const body={...payload(),profileRevision:'profile-v1'};
 const provider=async(_url,options)=>{calls++;const sent=JSON.parse(options.body);assert(!sent.input.includes(scope('user-a')));assert(!sent.input.includes('profile-v1'));return Response.json(result(plan()));};
 assert.equal((await call(body,{},provider,env)).response.status,200);assert.equal(calls,1);
 revision='profile-revoked';const denied=await call(body,{},provider,env);assert.equal(denied.response.status,409);assert.equal(denied.data.code,'PROFILE_CHANGED');assert.equal(calls,1);
 assert.equal((await call(payload(),{},provider,env)).response.status,200,'Manual facts do not depend on an existing saved profile');
});

test('a profile change while the AI request is pending prevents its mapping being returned',async()=>{
 let revision='profile-v1';const env={...syntheticEnvironment(),...configured},bucket=env.VAULT_BUCKET,read=bucket.get.bind(bucket);bucket.get=async key=>key==='vault/'+scope('user-a')?{etag:revision,text:()=>{throw new Error('No profile reads');}}:read(key);
 const denied=await call({...payload(),profileRevision:'profile-v1'},{},async()=>{revision='profile-deleted';return Response.json(result(plan()));},env);
 assert.equal(denied.response.status,409);assert.equal(denied.data.code,'PROFILE_CHANGED');assert.equal(denied.data.mappings,undefined);
});
