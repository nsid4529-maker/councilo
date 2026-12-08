import test from 'node:test';
import assert from 'node:assert/strict';
import { boundedJSON, BoundedJSONError } from '../worker/shared.js';

test('bounded JSON preserves distinct request and provider error statuses', async () => {
  for (const options of [{ oversizeStatus: 413, invalidStatus: 400 }, { oversizeStatus: 502, invalidStatus: 502 }]) {
    for (const source of [new Response('{}', { headers: { 'content-length': '100' } }), new Response('12345')]) {
      await assert.rejects(boundedJSON(source, 4, options), error => error instanceof BoundedJSONError && error.status === options.oversizeStatus);
    }
    for (const body of ['{invalid', new Uint8Array([34, 0xc3, 0x28, 34])]) {
      await assert.rejects(boundedJSON(new Response(body), 100, options), error => error instanceof BoundedJSONError && error.status === options.invalidStatus);
    }
  }
  await assert.rejects(boundedJSON(new Response(null), 10, { emptyMessage: 'Invalid request.' }), { status: 400, message: 'Invalid request.' });
  await assert.rejects(boundedJSON(new Response(null), 10, { invalidStatus: 502 }), { status: 502, message: 'Invalid JSON.' });
});

test('bounded JSON decodes split UTF-8 only after collecting bounded bytes', async () => {
  const bytes = new TextEncoder().encode('"£"');
  const body = new ReadableStream({ start(controller) {
    for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
    controller.close();
  } });
  assert.equal(await boundedJSON(new Response(body), bytes.length), '£');
  assert.equal(body.locked, false);
});

test('overflow cancels the stream and releases its lock before rejecting', async () => {
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array(5)); },
    cancel() { cancelled = true; },
  });
  await assert.rejects(boundedJSON(new Response(body), 4), { status: 413 });
  assert.equal(cancelled, true);
  assert.equal(body.locked, false);
});
