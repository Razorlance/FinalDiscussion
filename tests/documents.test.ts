import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractDocument } from '../lib/documents';

function pdf(text: string) {
  const stream = `BT /F1 12 Tf 10 50 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let data = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = data.length;
    data += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  return Buffer.from(`${data}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${data.length}\n%%EOF\n`);
}

test('extracts page-labeled PDF text and refuses PDFs without text', async () => {
  const actual = await extractDocument('minutes.pdf', pdf('Decision notes'));
  assert.deepEqual(actual.fragments, [{ label: 'minutes.pdf, page 1', text: 'Decision notes' }]);
  assert.equal(actual.truncated, false);
  await assert.rejects(extractDocument('empty.pdf', pdf('')), /OCR/);
});

test('limits attachment sizes and rejects mismatched or invalid content', async () => {
  await assert.rejects(extractDocument('broken.pdf', Buffer.from('not a PDF')), /not a PDF/);
  await assert.rejects(extractDocument('fake.docx', Buffer.from('not a DOCX')), /not a DOCX/);
  await assert.rejects(extractDocument('large.txt', Buffer.alloc(10 * 1024 * 1024 + 1)), /10 MB/);
  await assert.rejects(extractDocument('binary.txt', Buffer.from([0xff, 0x00])), /UTF-8/);
  const truncated = await extractDocument('long.md', Buffer.from('a'.repeat(100_000)));
  assert.equal(truncated.truncated, true);
  assert.ok(truncated.text.length <= 60_000 && truncated.fragments.every(item => item.text.length <= 4000));
});
