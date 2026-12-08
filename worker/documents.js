import {
  configuredKey,
  context,
  readRecord,
  writeRecord,
  readJSON,
  reply,
  fail,
  RequestError,
  exact,
  validRevision
} from './vault.js';
import {
  documentIdValid,
  validDocumentInput,
  validDocumentMetadata,
  documentSummary,
  DOCUMENT_MAX_BYTES,
  validBillFacts
} from '../dist/documents-model.js';

const documentCanonical = value =>
  JSON.stringify(value, (_, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map(key => [key, item[key]])
        )
      : item
  );
const documentTimestamp = value =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value));
function documentRecordValid(record) {
  if (
    !record ||
    !documentTimestamp(record.reviewedAt) ||
    !documentTimestamp(record.createdAt)
  )
    return false;
  const {reviewedAt, createdAt, billFactsReviewedAt, ...input} = record;
  return (
    (input.billFacts === undefined
      ? billFactsReviewedAt === undefined
      : documentTimestamp(billFactsReviewedAt)) && validDocumentInput(input)
  );
}
function documentIndexValid(record) {
  return (
    exact(record, ['version', 'documents']) &&
    record.version === 1 &&
    Array.isArray(record.documents) &&
    record.documents.length <= 50 &&
    new Set(record.documents.map(item => item.id)).size ===
      record.documents.length &&
    record.documents.every(
      item =>
        exact(item, [
          'id',
          'council',
          'metadata',
          'caseId',
          'sourceKind',
          'redactionConfirmed',
          'reviewedAt',
          'createdAt',
          'pageCount',
          'status'
        ]) &&
        ['pending', 'ready'].includes(item.status) &&
        documentIdValid(item.id) &&
        ['newham', 'southwark'].includes(item.council) &&
        validDocumentMetadata(item.metadata) &&
        typeof item.caseId === 'string' &&
        item.caseId.length <= 100 &&
        ['image', 'pdf'].includes(item.sourceKind) &&
        item.redactionConfirmed === true &&
        documentTimestamp(item.reviewedAt) &&
        documentTimestamp(item.createdAt) &&
        Number.isInteger(item.pageCount) &&
        item.pageCount >= 1 &&
        item.pageCount <= 8
    )
  );
}
async function documentContext(userId, env, namespace) {
  const key = configuredKey(env);
  if (!key) fail(503, 'Encrypted document storage is unavailable.');
  return context(userId, env, key, namespace);
}
async function documentIndex(userId, env) {
  const ctx = await documentContext(userId, env, 'document-index');
  const {record, revision} = await readRecord(
    ctx,
    documentIndexValid,
    256 * 1024
  );
  return {
    ctx,
    record: record || {version: 1, documents: []},
    revision,
    identityScope: ctx.path.slice(ctx.path.lastIndexOf('/') + 1)
  };
}
export async function getReviewedDocument(userId, documentId, env) {
  if (!documentIdValid(documentId)) return null;
  const index = await documentIndex(userId, env);
  if (!index.record.documents.some(item => item.id === documentId && item.status === 'ready')) return null;
  const ctx = await documentContext(userId, env, `documents/${documentId}`),
    {record} = await readRecord(
      ctx,
      documentRecordValid,
      DOCUMENT_MAX_BYTES * 2
    );
  return record ? documentSummary(record) : null;
}
export async function handleDocuments(request, env) {
  const url = new URL(request.url);
  if (url.pathname !== '/api/documents') return null;
  try {
    const userId = request.headers.get('oai-authenticated-user-id');
    if (!userId) fail(401, 'Sign in to access your documents.');
    if (!['GET', 'POST', 'PUT', 'DELETE'].includes(request.method))
      fail(405, 'Method not allowed.');
    const id = url.searchParams.get('id');
    if (
      [...url.searchParams.keys()].some(key => key !== 'id') ||
      url.searchParams.getAll('id').length > 1 ||
      (id !== null && !documentIdValid(id))
    )
      fail(400, 'Invalid document identifier.');
    if (
      request.method !== 'GET' &&
      request.headers.get('origin') !== url.origin
    )
      fail(403, 'Request origin is not allowed.');
    const index = await documentIndex(userId, env);
    if (request.method === 'GET') {
      if (!id)
        return reply({
          documents: index.record.documents,
          revision: index.revision,
          identityScope: index.identityScope
        });
      if (!index.record.documents.some(item => item.id === id))
        fail(404, 'This document is unavailable.');
      const ctx = await documentContext(userId, env, `documents/${id}`),
        result = await readRecord(
          ctx,
          documentRecordValid,
          DOCUMENT_MAX_BYTES * 2
        );
      return reply({
        ...result,
        summary: index.record.documents.find(item => item.id === id),
        pending: !result.record,
        indexRevision: index.revision,
        identityScope: index.identityScope
      });
    }
    const body = await readJSON(request, DOCUMENT_MAX_BYTES * 1.5);
    if (body?.identityScope !== index.identityScope)
      return reply(
        {
          error:
            'Your signed-in account changed. Reopen documents before continuing.',
          code: 'IDENTITY_CHANGED'
        },
        409
      );
    if (request.method === 'PUT') {
      if (
        !id ||
        !exact(body, [
          'identityScope',
          'revision',
          'indexRevision',
          'storageConsent',
          'billFacts'
        ]) ||
        body.storageConsent !== true ||
        !validRevision(body.revision) ||
        !validRevision(body.indexRevision) ||
        !validBillFacts(body.billFacts)
      )
        fail(
          400,
          'Review the printed bill facts separately from redaction, confirm encrypted storage, and use the current document revisions.'
        );
      if (body.indexRevision !== index.revision)
        fail(
          409,
          'The archive changed. Reopen this bill before saving its facts.'
        );
      if (
        !index.record.documents.some(
          item =>
            item.id === id &&
            item.status === 'ready' &&
            item.metadata.documentType === 'bill'
        )
      )
        fail(404, 'This reviewed bill is unavailable.');
      const ctx = await documentContext(userId, env, `documents/${id}`),
        previous = await readRecord(
          ctx,
          documentRecordValid,
          DOCUMENT_MAX_BYTES * 2
        );
      if (!previous.record || previous.record.metadata.documentType !== 'bill')
        fail(404, 'This reviewed bill is unavailable.');
      if (previous.revision !== body.revision)
        fail(
          409,
          'This bill changed. Reopen it and review the printed facts again.'
        );
      const latest = await documentIndex(userId, env);
      if (
        latest.revision !== body.indexRevision ||
        !latest.record.documents.some(
          item => item.id === id && item.status === 'ready'
        )
      )
        fail(
          409,
          'The archive changed. Reopen this bill before saving its facts.'
        );
      const record = {
        ...previous.record,
        billFacts: body.billFacts,
        billFactsReviewedAt: new Date().toISOString()
      };
      const revision = await writeRecord(ctx, record, previous.revision);
      const confirmed = await readRecord(
          ctx,
          documentRecordValid,
          DOCUMENT_MAX_BYTES * 2
        ),
        finalIndex = await documentIndex(userId, env);
      if (
        confirmed.revision !== revision ||
        !confirmed.record ||
        !finalIndex.record.documents.some(
          item => item.id === id && item.status === 'ready'
        )
      )
        fail(
          409,
          'This bill changed while saving. Reopen it to check which facts were kept.'
        );
      return reply({
        record: confirmed.record,
        revision,
        indexRevision: finalIndex.revision,
        identityScope: index.identityScope
      });
    }
    if (request.method === 'DELETE') {
      if (
        !id ||
        !index.record.documents.some(item => item.id === id) ||
        !exact(body, ['identityScope', 'revision', 'indexRevision']) ||
        !validRevision(body.revision) ||
        body.indexRevision !== index.revision
      )
        fail(409, 'The archive changed. Reload before removing this document.');
      const ctx = await documentContext(userId, env, `documents/${id}`);
      await writeRecord(ctx, {deleted: true}, body.revision);
      let latest = index;
      for (let attempt = 0; attempt < 3; attempt++) {
        latest.record.documents = latest.record.documents.filter(
          item => item.id !== id
        );
        try {
          const revision = await writeRecord(
            latest.ctx,
            latest.record,
            latest.revision
          );
          return reply({
            removed: true,
            documents: latest.record.documents,
            revision,
            identityScope: index.identityScope
          });
        } catch (error) {
          if (
            !(error instanceof RequestError) ||
            error.status !== 409 ||
            attempt === 2
          )
            throw error;
          latest = await documentIndex(userId, env);
        }
      }
    }
    if (
      id ||
      !exact(body, [
        'identityScope',
        'revision',
        'storageConsent',
        'document'
      ]) ||
      !validRevision(body.revision) ||
      body.storageConsent !== true ||
      !validDocumentInput(body.document)
    )
      fail(
        400,
        'Review every redacted page and the metadata, then confirm encrypted storage. Originals, PDFs, hidden text and extra fields are not accepted.'
      );
    if (body.revision !== index.revision)
      fail(409, 'The archive changed. Reload it before saving.');
    const input = body.document;
    if (input.caseId) {
      const workspaceCtx = await documentContext(userId, env, 'workspace');
      const {record: workspace} = await readRecord(
        workspaceCtx,
        value => value?.workspace?.version === 1,
        512 * 1024
      );
      if (
        !workspace?.workspace?.accounts?.[input.council]?.cases?.some(
          item => item.id === input.caseId
        )
      )
        fail(
          400,
          'Choose a saved case belonging to this council and signed-in workspace.'
        );
    }
    const ctx = await documentContext(userId, env, `documents/${input.id}`),
      existing = await readRecord(
        ctx,
        documentRecordValid,
        DOCUMENT_MAX_BYTES * 2
      );
    let record = existing.record;
    if (record) {
      const {reviewedAt, createdAt, billFactsReviewedAt, ...previous} = record;
      if (documentCanonical(previous) !== documentCanonical(input))
        fail(
          409,
          'A different document already uses this identifier. Start a new import; existing evidence is never overwritten.'
        );
    } else {
      if (existing.revision !== null)
        fail(409, 'This document was removed. Start a new import.');
      const now = new Date().toISOString();
      record = {
        ...input,
        reviewedAt: now,
        createdAt: now,
        ...(input.billFacts ? {billFactsReviewedAt: now} : {})
      };
    }
    const summary = documentSummary(record);
    let reservedRevision = index.revision;
    if (!index.record.documents.some(item => item.id === input.id)) {
      if (index.record.documents.length >= 50)
        fail(
          409,
          'This archive already has 50 documents. Review and remove an unwanted copy before adding another.'
        );
      // Reserve a visible, removable slot before writing page data. A competing import
      // cannot leave invisible content behind or exceed the archive limit.
      index.record.documents.push({...summary, status: 'pending'});
      reservedRevision = await writeRecord(
        index.ctx,
        index.record,
        index.revision
      );
    }
    if (!existing.record) await writeRecord(ctx, record, null);
    index.record.documents = index.record.documents.map(item =>
      item.id === input.id ? {...summary, status: 'ready'} : item
    );
    const revision = await writeRecord(
      index.ctx,
      index.record,
      reservedRevision
    );
    return reply(
      {
        document: summary,
        documents: index.record.documents,
        revision,
        identityScope: index.identityScope
      },
      201
    );
  } catch (error) {
    return reply(
      {
        error:
          error instanceof RequestError
            ? error.message
            : 'Document saving was not confirmed. Keep the source on your device. Reload the archive to view or remove any pending entry before retrying.'
      },
      error instanceof RequestError ? error.status : 500
    );
  }
}
