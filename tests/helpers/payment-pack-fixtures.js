import {receiptDocument, receiptPayment} from './payment-receipt-fixtures.js';
import {documentSummary} from '../../dist/documents-model.js';
import {paymentWithReceipt} from '../../dist/payment-receipts.js';
import {
  arrangementComparisonCase,
  arrangementComparisonDraft,
  freshArrangementComparison,
} from '../../dist/arrangement-comparison.js';
import {paymentPackComparisons} from '../../dist/payment-evidence-pack.js';
export function packFixture(councilId = 'newham', {legacy = false} = {}) {
  const record = {
    ...receiptDocument(),
    council: councilId,
    reviewedAt: '2026-12-04T12:00:00.000Z',
    createdAt: '2026-12-04T12:00:00.000Z',
  };
  const payment = paymentWithReceipt(
    {...receiptPayment(), paid: true},
    record,
    'SYNTHETIC-ACCOUNT',
    '2026-12-04T12:00:00.000Z',
  );
  const value = {
    ...freshArrangementComparison(councilId),
    accountReference: 'SYNTHETIC-ACCOUNT',
    taxYear: '2026/2027',
    arrangementReference: 'SYNTHETIC',
    obligations: [{id: 'o', dueDate: '2026-12-01', amountPence: 1200000}],
    payments: [
      {
        id: 'p',
        sourceId: payment.id,
        date: '2026-12-01',
        amountPence: 1200000,
        reference: 'SYNTHETIC',
        proofReference: 'Archived copy ' + record.id,
        proofDocumentId: record.id,
        allocations: [{obligationId: 'o', amountPence: 1200000}],
      },
    ],
  };
  const item = arrangementComparisonCase(
    {id: 'synthetic-case', title: 'Synthetic recovery case', logs: []},
    value,
    arrangementComparisonDraft(value, '2026-12-06'),
    '2026-12-06',
  );
  if (legacy) delete item.arrangementComparison;
  return {
    value,
    item,
    councilId,
    comparison: paymentPackComparisons(item, councilId)[0],
    payments: [payment],
    summaries: [{...documentSummary(record), status: 'ready'}],
    records: [record],
  };
}
