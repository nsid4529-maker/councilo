import {documentIdValid, validDocumentInput, validDocumentMetadata} from './documents-model.js';

export function caseProofReferences(item) {
  const ids = [
    ...[...(item?.notes || '').matchAll(/(?:^|\n)Reviewed document: ([a-f0-9-]{36})(?=\n|$)/gi)].map(match => match[1]),
    ...(item?.noticeFacts || []).map(value => value.documentId),
    ...(item?.correspondence?.entries || []).map(value => value.documentId),
    ...(item?.arrearsTimeline?.entries || []).map(value => value.documentId),
    ...(item?.affordabilityAdvice?.events || []).flatMap(value => value.documentIds || [])
  ];
  return [...new Set(ids.filter(documentIdValid).map(id => id.toLowerCase()))];
}
export function caseProofCandidates(documents, item, councilId) {
  if (!['newham', 'southwark'].includes(councilId) || !item?.id || !Array.isArray(documents)) return [];
  const references = new Set(caseProofReferences(item));
  return documents.filter(value => value?.status === 'ready' && value.council === councilId && documentIdValid(value.id) &&
    validDocumentMetadata(value.metadata) && (value.caseId === item.id || (!value.caseId && references.has(value.id.toLowerCase()))));
}
export function caseProofMatches(record, summary, item, councilId) {
  if (!record || !summary || !caseProofCandidates([summary], item, councilId).length) return false;
  const {createdAt, reviewedAt, ...input} = record;
  return Boolean(validDocumentInput(input) && typeof reviewedAt === 'string' && Number.isFinite(Date.parse(reviewedAt)) &&
    record.id === summary.id && record.council === councilId && record.caseId === summary.caseId &&
    reviewedAt === summary.reviewedAt && JSON.stringify(record.metadata) === JSON.stringify(summary.metadata));
}
