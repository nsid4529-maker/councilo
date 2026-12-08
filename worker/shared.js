export const object = value =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
export const exact = (value, keys) =>
  object(value) &&
  Object.keys(value).length === keys.length &&
  keys.every(key => Object.hasOwn(value, key));

export class BoundedJSONError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Callers retain their own content-type policy and public error contract.
// Bound bytes while streaming, then decode strictly: replacement characters
// must not turn malformed input into a different valid resident record.
export async function boundedJSON(
  source,
  limit,
  {
    oversizeStatus = 413,
    invalidStatus = 400,
    emptyMessage = 'Invalid JSON.'
  } = {}
) {
  const reject = (status, message) => {
    throw new BoundedJSONError(status, message);
  };
  if (Number(source.headers.get('content-length')) > limit)
    reject(oversizeStatus, 'Request is too large.');
  const reader = source.body?.getReader();
  if (!reader) reject(invalidStatus, emptyMessage);
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        reject(oversizeStatus, 'Request is too large.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));
  } catch {
    reject(invalidStatus, 'Invalid JSON.');
  }
}
