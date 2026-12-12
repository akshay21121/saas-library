function escapePdfText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[^\x20-\x7E]/g, ' ');
}

export interface PrintableDocumentInput {
  title: string;
  libraryName: string;
  libraryAddress?: string | null;
  libraryContact?: string | null;
  libraryEmail?: string | null;
  gstin?: string | null;
  receiptHeader?: string | null;
  receiptFooter?: string | null;
  documentNumber: string;
  issueDate: string;
  dueDate?: string;
  studentName: string;
  studentMobile: string;
  membershipPlan?: string | null;
  billingPeriod?: string | null;
  paymentDate?: string | null;
  currency: string;
  items: Array<{
    description: string;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
  }>;
  subtotal: number;
  discountTotal: number;
  lateFeeTotal: number;
  extraCharges: number;
  totalAmount: number;
  paidAmount: number;
  paymentLine?: string;
}

/**
 * Generates a self-contained PDF 1.4 document buffer without external binaries.
 */
export function generateBrandedDocumentPdfBuffer(doc: PrintableDocumentInput): Buffer {
  const lines: string[] = [
    `${doc.libraryName} — ${doc.title}`,
    ...(doc.libraryAddress ? [`Address: ${doc.libraryAddress}`] : []),
    ...(doc.libraryContact || doc.libraryEmail
      ? [`Contact: ${doc.libraryContact ?? '-'} | Email: ${doc.libraryEmail ?? '-'}`]
      : []),
    ...(doc.gstin ? [`GSTIN: ${doc.gstin}`] : []),
    ...(doc.receiptHeader ? [doc.receiptHeader] : []),
    '----------------------------------------------------------------',
    `Document #: ${doc.documentNumber}    Date: ${doc.issueDate}`,
    ...(doc.dueDate ? [`Due Date: ${doc.dueDate}`] : []),
    ...(doc.membershipPlan ? [`Plan: ${doc.membershipPlan}`] : []),
    ...(doc.billingPeriod ? [`Billing Period: ${doc.billingPeriod}`] : []),
    ...(doc.paymentDate ? [`Payment Date: ${doc.paymentDate}`] : []),
    `Student: ${doc.studentName} (${doc.studentMobile})`,
    '----------------------------------------------------------------',
    'ITEMS:',
    ...doc.items.map(
      (item) =>
        `  ${item.description} (x${item.quantity} @ ${doc.currency} ${item.unitPrice.toFixed(2)}) = ${doc.currency} ${item.totalPrice.toFixed(2)}`,
    ),
    '----------------------------------------------------------------',
    `Subtotal:       ${doc.currency} ${doc.subtotal.toFixed(2)}`,
    `Late Fee:       ${doc.currency} ${doc.lateFeeTotal.toFixed(2)}`,
    `Extra Charges:  ${doc.currency} ${doc.extraCharges.toFixed(2)}`,
    `Discount:      -${doc.currency} ${doc.discountTotal.toFixed(2)}`,
    `Total Amount:   ${doc.currency} ${doc.totalAmount.toFixed(2)}`,
    `Paid Amount:    ${doc.currency} ${doc.paidAmount.toFixed(2)}`,
    `Balance Due:    ${doc.currency} ${Math.max(0, doc.totalAmount - doc.paidAmount).toFixed(2)}`,
    ...(doc.paymentLine ? [doc.paymentLine] : []),
    ...(doc.receiptFooter ? ['----------------------------------------------------------------', doc.receiptFooter] : []),
  ];

  const streamOps = ['BT', '/F1 10 Tf', '50 760 Td', '14 TL'];
  lines.forEach((line, idx) => {
    const escaped = escapePdfText(line);
    if (idx === 0) {
      streamOps.push(`(${escaped}) Tj`);
    } else {
      streamOps.push(`T* (${escaped}) Tj`);
    }
  });
  streamOps.push('ET');
  const streamContent = streamOps.join('\n');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}
