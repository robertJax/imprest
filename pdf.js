// Builds the retirement report as an A4 PDF. The two libraries load only when a report is asked for.
import { showDay, today, vt, group } from './format.js';
import { foreign, rateText } from './fx.js';
import { receiptSum } from './reconcile.js';
import { balanceLabel, issueText, rateNote } from './report.js';
import { photoUrl } from './store.js';

const LIBS = [
  'jspdf.js',
  'autotable.js',
];
const load = (src) =>
  new Promise((ok, fail) => {
    if (document.querySelector(`script[data-ok="${src}"]`)) return ok();
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => { s.dataset.ok = src; ok(); };
    s.onerror = () => { s.remove(); fail(new Error('Check your internet and try again.')); };
    document.head.append(s);
  });

// The PDF's built-in font has Western European letters only.
const plain = (s) =>
  String(s).replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/[^\x20-\xFF\n]/g, '?');

const picture = (id) =>
  new Promise((ok) => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        c.getContext('2d').drawImage(img, 0, 0);
        ok({ data: c.toDataURL('image/jpeg', 0.75), w: c.width, h: c.height });
      } catch { ok(null); }
    };
    img.onerror = () => ok(null);
    img.src = photoUrl(id);
  });

/** Resolves the PDF and how many photos could not be read. */
export async function makePdf(imprest, r) {
  for (const src of LIBS) await load(src);
  const doc = new window.jspdf.jsPDF({ unit: 'pt', format: 'a4' });
  const L = 42, W = 595 - 84, BOTTOM = 800;
  let y = 60;
  const text = (s, size, opt = {}) => {
    doc.setFont('helvetica', opt.bold ? 'bold' : 'normal').setFontSize(size).setTextColor(opt.color ?? '#14241f');
    doc.text(plain(s), opt.x ?? L, opt.y ?? y, { maxWidth: opt.w ?? W });
  };
  const room = (n) => { if (y + n > BOTTOM) { doc.addPage(); y = 60; } };
  const table = (opt) => {
    doc.autoTable({
      startY: y, margin: { left: L, right: L, top: 48, bottom: 48 }, theme: 'plain', rowPageBreak: 'avoid',
      styles: { font: 'helvetica', fontSize: 9, textColor: '#14241f', cellPadding: { top: 4, bottom: 4, left: 0, right: 6 }, lineColor: '#cfd8d3', lineWidth: { bottom: 0.5 } },
      headStyles: { textColor: '#50635c', fontSize: 8.5, lineColor: '#14241f' }, footStyles: { fontStyle: 'bold', lineWidth: 0 }, showFoot: 'lastPage',
      ...opt,
    });
    y = doc.lastAutoTable.finalY + 24;
  };
  const heading = (s) => { room(70); text(s, 13, { bold: true }); y += 8; };
  const right = { halign: 'right' };
  const rightHeads = (cols) => (d) => { if (cols.includes(d.column.index)) d.cell.styles.halign = 'right'; };

  text('Imprest retirement', 20, { bold: true }); y += 16;
  text(imprest.retiredOn ? `Retired ${showDay(imprest.retiredOn)}` : `Draft as at ${showDay(today())}. Not yet retired.`, 10, { color: imprest.retiredOn ? '#14241f' : '#a8231a' });
  y += 12;
  const rates = imprest.currencies.filter((c) => c.bankRate && r.items.some((e) => e.currency === c.code))
    .map((c) => ['Exchange rate', `1 ${c.code} = VT ${rateText(c.bankRate)}, bank rate${c.source ? ` (${c.source})` : ''}`]);
  table({
    body: [['Imprest holder', imprest.holder], ['Reference', imprest.reference || 'Not recorded'], ['Purpose', imprest.purpose], ['Date issued', showDay(imprest.dateIssued)], ...rates].map((x) => x.map(plain)),
    styles: { font: 'helvetica', fontSize: 10, textColor: '#14241f', cellPadding: { top: 2, bottom: 2, left: 0, right: 6 }, lineWidth: 0 },
    columnStyles: { 0: { cellWidth: 95, textColor: '#50635c' } },
  });
  heading('Summary');
  table({
    tableWidth: 320, columnStyles: { 1: right },
    body: [['Imprest issued', vt(r.issued)], ['Total spent', vt(r.spent)], [balanceLabel(r.balance), vt(Math.abs(r.balance))], ['Total of receipts', vt(r.receiptTotal)], ['Difference between spending and receipts', vt(r.difference)],
      ...(imprest.refundRef ? [['Refund receipt no.', plain(imprest.refundRef)]] : [])],
    didParseCell: (d) => { if (d.row.index === 2) d.cell.styles.fontStyle = 'bold'; },
  });
  heading('Spending history');
  table({
    head: [['Item', 'Date', 'Paid to', 'Category', 'Receipt no.', 'Amount paid', 'Spent (VT)', 'Receipts (VT)']],
    body: r.items.map((e, i) => [
      i + 1, showDay(e.date), plain(e.payee + (e.description ? `\n${e.description}` : '')), e.category,
      plain(e.receipts.map((x) => x.number).filter(Boolean).join(', ')),
      e.foreignAmount === null ? vt(e.amount) : `${foreign(e.currency, e.foreignAmount)}\nat ${rateText(e.rate)}, ${rateNote(e)}`,
      group(e.amount), e.receipts.length ? group(receiptSum(e.receipts)) : 'None',
    ]),
    foot: [['Total', '', '', '', '', '', group(r.spent), group(r.receiptTotal)]],
    columnStyles: { 0: { cellWidth: 30 }, 1: { cellWidth: 60 }, 3: { cellWidth: 72 }, 4: { cellWidth: 52 }, 5: { ...right, cellWidth: 92 }, 6: { ...right, cellWidth: 52 }, 7: { ...right, cellWidth: 60 } },
    didParseCell: rightHeads([5, 6, 7]),
  });
  if (r.issues.length) {
    heading('Where receipts and spending do not match');
    table({
      head: [['Item', 'Paid to', 'Difference', 'Explanation', 'Amount (VT)']],
      body: r.issues.map((i) => [i.itemNo, plain(i.expense.payee), issueText(i), plain(i.expense.noReceiptReason || 'No explanation given'), (i.gap < 0 ? '-' : '') + group(i.gap)]),
      foot: [['Total', '', '', '', (r.difference < 0 ? '-' : '') + group(r.difference)]],
      columnStyles: { 0: { cellWidth: 30 }, 1: { cellWidth: 110 }, 4: { ...right, cellWidth: 65 } }, didParseCell: rightHeads([4]),
    });
  } else if (r.items.length) { room(30); text('Every item has receipts that add up to the amount spent.', 10); y += 24; }
  if (r.byCategory.length) {
    heading('Spending by category');
    table({ tableWidth: 320, columnStyles: { 1: right }, body: r.byCategory.map((c) => [c.category, vt(c.amount)]) });
  }
  room(54); y += 30;
  doc.setDrawColor('#14241f').setLineWidth(0.7).line(L, y, L + 230, y).line(L + W - 230, y, L + W, y);
  y += 13;
  text('Imprest holder, signature and date', 9); text('Checked by, signature and date', 9, { x: L + W - 230 });

  let missing = 0, slot = 0;
  for (const [i, e] of r.items.entries()) {
    for (const x of e.receipts) {
      if (!x.photo) continue;
      const p = await picture(x.photo);
      if (!p) { missing++; continue; }
      if (slot % 4 === 0) { doc.addPage(); if (!slot) text('Receipt photos', 13, { bold: true, y: 50 }); }
      const bx = L + (slot % 2) * (W / 2 + 6), by = 76 + Math.floor((slot % 4) / 2) * 362, bw = W / 2 - 6, bh = 318;
      const k = Math.min(bw / p.w, bh / p.h);
      text(`Item ${i + 1}: ${e.payee}`.slice(0, 48), 9, { bold: true, x: bx, y: by, w: bw });
      text(`${x.foreignAmount === null ? vt(x.amount) : `${foreign(e.currency, x.foreignAmount)} (${vt(x.amount)})`}${x.number ? `, no. ${x.number}` : ''}`.slice(0, 52), 9, { x: bx, y: by + 11, w: bw });
      doc.addImage(p.data, 'JPEG', bx, by + 18, p.w * k, p.h * k);
      slot++;
    }
  }
  return { blob: doc.output('blob'), missing };
}
