import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer, get} from 'node:http';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {localPort} from '../scripts/local-server.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
async function unusedPort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}
function child(t, args, port) {
  const process = spawn(globalThis.process.execPath, args, {cwd:root,
    env:{...globalThis.process.env, PORT:String(port)}, stdio:['ignore', 'pipe', 'pipe']});
  let output = '';
  process.stdout.on('data', data => {output += data;});
  process.stderr.on('data', data => {output += data;});
  const exited = once(process, 'exit').then(([code, signal]) => ({code, signal}));
  t.after(() => {if (process.exitCode === null && process.signalCode === null) process.kill('SIGKILL');});
  return {process, exited, output:() => output, async ready(text = 'http://127.0.0.1:') {
    for (let attempt = 0; attempt < 200; attempt++) {
      if (output.includes(text)) return;
      if (process.exitCode !== null || process.signalCode !== null) throw new Error(output || 'Child exited before readiness');
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error('Local child did not become ready: ' + output);
  }};
}

test('PORT accepts only an explicit TCP port and retains each entrypoint default', () => {
  assert.equal(localPort(undefined, 4173), 4173);
  assert.equal(localPort(undefined, 4174), 4174);
  for (const value of ['1', '4175', '65535']) assert.equal(localPort(value, 4173), Number(value));
  for (const value of ['', '0', '-1', '65536', '1.5', ' 4175', '1e3', '42abc'])
    assert.throws(() => localPort(value, 4173), /PORT must/);
});

test('importing local factories adds no signal handlers or listening server', {timeout:5000}, async t => {
  const source = `import assert from 'node:assert/strict';
    const before=['SIGINT','SIGTERM'].map(signal=>process.listenerCount(signal));
    const {createPreviewServer}=await import('./scripts/preview.mjs');
    const {createDemoServer}=await import('./scripts/demo.mjs');
    assert.deepEqual(['SIGINT','SIGTERM'].map(signal=>process.listenerCount(signal)),before);
    assert.equal(createPreviewServer().listening,false); assert.equal(createDemoServer().listening,false);`;
  const run = child(t, ['--input-type=module', '-e', source], 'invalid');
  assert.deepEqual(await run.exited, {code:0, signal:null});
});

test('both CLI entrypoints reject invalid PORT without opening a listener', {timeout:5000}, async t => {
  for (const file of ['preview', 'demo']) {
    const run = child(t, [`scripts/${file}.mjs`], '65536');
    assert.deepEqual(await run.exited, {code:1, signal:null});
    assert.match(run.output(), /PORT must be a whole number/);
    assert(!run.output().includes('http://'));
  }
});

test('both CLI entrypoints serve configured loopback ports and exit cleanly on either signal', {timeout:10000}, async t => {
  for (const [file, signal] of [['preview', 'SIGINT'], ['demo', 'SIGTERM']]) {
    const port = await unusedPort(), run = child(t, [`scripts/${file}.mjs`], port);
    await run.ready();
    const response = await fetch(`http://127.0.0.1:${port}/api/session`);
    const session = await response.json();
    assert.equal(session.authMode, file === 'demo' ? 'synthetic-demo' : 'unconfigured');
    run.process.kill(signal);
    assert.deepEqual(await run.exited, {code:0, signal:null});
  }
});

test('shutdown finishes an in-flight response before exiting', {timeout:5000}, async t => {
  const port = await unusedPort();
  const source = `import {createServer} from 'node:http'; import {launchLocalServer} from './scripts/local-server.mjs';
    const server=createServer((req,res)=>{console.log('inflight');setTimeout(()=>res.end('synthetic completed'),150);});
    server.on('listening',()=>{if(server.address().address!=='127.0.0.1')throw Error('not loopback');});
    launchLocalServer(server,{defaultPort:4173,label:'test',notice:'synthetic',shutdownMs:1500});`;
  const run = child(t, ['--input-type=module', '-e', source], port);
  await run.ready();
  const result = fetch(`http://127.0.0.1:${port}`).then(response => response.text());
  await run.ready('inflight');
  const start = Date.now();
  run.process.kill('SIGTERM');
  assert.equal(await result, 'synthetic completed');
  assert.deepEqual(await run.exited, {code:0, signal:null});
  assert(Date.now() - start < 1200, 'completed response must close before the forced 1500ms deadline');
});

test('shutdown bounds a stuck connection instead of waiting forever', {timeout:5000}, async t => {
  const port = await unusedPort();
  const source = `import {createServer} from 'node:http'; import {launchLocalServer} from './scripts/local-server.mjs';
    const server=createServer(()=>{console.log('inflight');setInterval(()=>{},1000);});
    launchLocalServer(server,{defaultPort:4173,label:'test',notice:'synthetic',shutdownMs:100});`;
  const run = child(t, ['--input-type=module', '-e', source], port);
  await run.ready();
  const request = get(`http://127.0.0.1:${port}`);
  const closed = new Promise(resolve => request.on('error', resolve));
  t.after(() => request.destroy());
  await run.ready('inflight');
  run.process.kill('SIGINT');
  assert.deepEqual(await run.exited, {code:0, signal:null});
  assert(await closed instanceof Error);
});
