import {deflateSync} from 'node:zlib';
function chunk(type, data) {
  const value = Buffer.alloc(data.length + 12);
  value.writeUInt32BE(data.length);
  value.write(type, 4);
  data.copy(value, 8);
  let crc = 0xffffffff;
  for (const byte of value.subarray(4, -4)) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++)
      crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  value.writeUInt32BE((crc ^ 0xffffffff) >>> 0, value.length - 4);
  return value;
}
const header = Buffer.alloc(13);
header.writeUInt32BE(1);
header.writeUInt32BE(1, 4);
header[8] = 8;
header[9] = 6;
export const receiptPNG = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', header),
  chunk('IDAT', deflateSync(Buffer.from([0, 0, 0, 0, 255]))),
  chunk('IEND', Buffer.alloc(0))
]).toString('base64');
export const receiptId = '10000000-0000-4000-8000-000000000040';
export const receiptPayment = () => ({
  id: 'synthetic-payment',
  date: '2026-12-01',
  amount: 12000,
  paid: false,
  year: '2026/27',
  note: 'Exact original resident note $&'
});
export const receiptDocument = () => ({
  id: receiptId,
  council: 'newham',
  caseId: '',
  metadata: {
    documentType: 'confirmation',
    accountReference: 'SYNTHETIC-ACCOUNT',
    taxYear: '2026/2027',
    noticeDate: '2026-12-01',
    deadline: '',
    hearingDate: '',
    totalPence: 5000
  },
  sourceKind: 'image',
  redactionConfirmed: true,
  pages: [{png: receiptPNG, width: 1, height: 1, reviewed: true}]
});
export const reviewedReceipt = () => ({
  ...receiptDocument(),
  status: 'ready',
  reviewedAt: '2026-12-04T12:00:00.000Z',
  createdAt: '2026-12-04T12:00:00.000Z'
});
