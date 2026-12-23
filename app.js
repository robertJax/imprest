import { daysBetween, group, parseVt, showDay, today, typedVt, vt } from './format.js';
import { CURRENCIES, foreign, minorText, parseMinor, parseRate, RATE_ONE, rateText, receiptsToVatu, toVatu, typedDecimal } from './fx.js';
import { reconcile } from './reconcile.js';
import { balanceLabel, fileBase, issueText, reportCsv } from './report.js';
import { makePdf } from './pdf.js';
import { guideRates, handOver, makeBackup, openStore, photoUrl, restoreBackup } from './store.js';

const CATEGORIES = ['Transport', 'Fuel', 'Accommodation', 'Meals', 'Supplies', 'Hire', 'Communication', 'Other'];
// Market rates, shown only as a guide and to catch typing mistakes. Replaced by the latest ones when there is internet.
let GUIDE_DAY = '2026-12-22';
const GUIDE = { FJD: 53.17, AUD: 80.11, NZD: 66.3, SBD: 15.05, XPF: 1.1064, PGK: 26.92, USD: 123.56, EUR: 132.03, SGD: 94.95, CNY: 18.42, JPY: 0.7647, GBP: 157.68, WST: 43.32, TOP: 51.3 };

const app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const newId = () => Date.now() * 1000 + Math.floor(Math.random() * 1000);

let db = null, assets = null;
const downloads = {
  async save({ filename, data }) {
    // Making the file can outlast the first tap, and a phone only shares from a fresh one.
    if (await ask('Your file is ready', filename, 'Save or share', 'Cancel')) await handOver(filename, data);
  },
};
let imprests = null, expenses = null, stale = true, fatal = '';
/** view: home | imprest | edit | spend | retire. draft: the open form. */
let state = { view: 'home', id: null, draft: null };
let busy = false, message = '';

// ---------- data ----------
const priced = (e, imprest) => {
  if (e.foreignAmount === null) return e;
  // A bank rate lives on the imprest, so correcting it there corrects every item that uses it.
  const rate = e.rateKind === 'bank' ? (imprest.currencies.find((c) => c.code === e.currency)?.bankRate ?? e.rate) : e.rate;
  const parts = receiptsToVatu(e.receipts.map((r) => r.foreignAmount), rate);
  return { ...e, rate, amount: toVatu(e.foreignAmount, rate), receipts: e.receipts.map((r, i) => ({ ...r, amount: parts[i] })) };
};
const itemsOf = (imprest) => expenses.filter((e) => e.imprestId === imprest.id).map((e) => priced(e, imprest));
const current = () => imprests.find((i) => i.id === state.id);

/** Saving waits for the store to confirm, so "saved" is never shown for something that did not arrive. */
const confirmed = (promise) => {
  let timer;
  return Promise.race([promise, new Promise((_, no) => { timer = setTimeout(() => no({ message: 'The phone did not answer. Press Save again.' }), 15000); })]).finally(() => clearTimeout(timer));
};
const strip = ({ id, ...rest }) => rest;
const put = (kind, doc) => confirmed(db.doc(`${kind}/${doc.id}`).set(strip(doc)));
const drop = (kind, id) => confirmed(db.doc(`${kind}/${id}`).delete());
const dropPhotos = (ids) => ids.forEach((id) => id && assets?.delete(id).catch(() => {}));

// ---------- pieces ----------
const field = (key, label, value, o = {}) =>
  `<label><span>${esc(label)}</span><input id="${key}" data-f="${key}" value="${esc(value)}" ${o.attr ?? ''} class="${o.cls ?? ''}" autocomplete="off"></label>${o.error ? `<p class="bad" role="alert">${esc(o.error)}</p>` : ''}`;
const date = (key, label, value) => `<label class="date"><span>${label}</span><input type="date" id="${key}" data-f="${key}" value="${esc(value)}"></label>`;
const bar = (left, title, right = '') => `<div class="bar">${left}<h1>${esc(title)}</h1>${right || '<span></span>'}</div>`;
const link = (act, text, end) => `<button class="link ${end ? 'end' : ''}" data-a="${act}">${text}</button>`;
const row = (a, b, cls = '') => `<div class="row ${cls}"><div>${esc(a)}</div><div>${esc(b)}</div></div>`;
const note = () => (message ? `<p class="bad" role="alert">${esc(message)}</p>` : '');
const staleNote = () => (stale ? '<p class="warn">Not connected yet. What you see may be out of date.</p>' : '');

function due(i) {
  if (i.retiredOn) return `<p class="good">Retired ${showDay(i.retiredOn)}</p>`;
  if (!i.retireBy) return '';
  const d = daysBetween(today(), i.retireBy), s = Math.abs(d) === 1 ? '' : 's';
  return `<p class="${d < 0 ? 'bad' : d <= 7 ? 'warn' : 'good'}">${d < 0 ? `Overdue to retire by ${-d} day${s}` : d === 0 ? 'Retire today' : `Retire in ${d} day${s}, by ${showDay(i.retireBy)}`}</p>`;
}
function balance(r) {
  const whole = Math.max(r.issued, r.spent) / 100;
  return `<div><div class="label" style="margin:0">${r.balance < 0 ? 'Overspent' : 'Cash left'}</div><div class="big ${r.balance < 0 ? 'over' : ''}">${vt(Math.abs(r.balance))}</div><div class="sub">${vt(r.spent)} spent of ${vt(r.issued)}</div></div>
  <div><div class="meter" aria-hidden="true"><i style="width:${r.covered / whole}%"></i><i style="width:${r.uncovered / whole}%"></i></div><div class="key"><span>With receipt ${vt(r.covered)}</span><span>Not on a receipt ${vt(r.uncovered)}</span></div></div>`;
}

// ---------- screens ----------
const screens = {
  home() {
    const card = (i) => `<button class="card" data-a="open" data-id="${i.id}"><div><b>${esc(i.purpose)}</b><div class="sub">${esc(i.reference)}</div></div>${balance(reconcile(i, itemsOf(i)))}${due(i)}</button>`;
    const sorted = [...imprests].sort((a, b) => b.dateIssued.localeCompare(a.dateIssued) || b.id - a.id);
    const open = sorted.filter((i) => !i.retiredOn), done = sorted.filter((i) => i.retiredOn);
    return `<h1>Imprests</h1>${staleNote()}${note()}
    ${imprests.length ? '' : '<div class="card"><b>No imprest recorded yet</b><p>Enter the amount you were given, then add each thing you pay for with a photo of its receipt. When you retire the imprest, you get the full spending history and a list of anything the receipts do not cover.</p></div>'}
    ${open.map(card).join('')}<button class="${open.length ? 'quiet' : ''}" data-a="new">New imprest</button>
    ${done.length ? `<h2>Retired</h2>${done.map((i) => `<button class="card" data-a="open" data-id="${i.id}">${row(i.purpose, vt(reconcile(i, itemsOf(i)).spent))}${due(i)}</button>`).join('')}` : ''}
    <h2>Backup</h2><div class="card"><p>Your records are only on this phone. Save a backup file after each day of spending, and keep it somewhere else such as OneDrive or email.</p>
    ${imprests.length ? '<button class="quiet" data-a="backup">Save a backup</button>' : ''}<div class="btn quiet pick">Restore a backup<input type="file" accept=".json,application/json" aria-label="Restore a backup" data-pick="backup"></div></div>`;
  },

  imprest() {
    const i = current(), r = reconcile(i, itemsOf(i)), open = !i.retiredOn;
    const issue = new Map(r.issues.map((x) => [x.expense.id, x]));
    const newest = [...r.items].reverse();
    const item = (e) => {
      const p = e.receipts.find((x) => x.photo)?.photo, x = issue.get(e.id);
      return `<button class="item" data-a="spend" data-id="${e.id}" ${open ? '' : 'disabled'}><div class="thumb ${e.receipts.length ? '' : 'no'}" aria-hidden="true">${p ? `<img src="${photoUrl(p)}" alt="" loading="lazy">` : e.receipts.length ? '&#10003;' : '?'}</div>
      <div><div class="row"><b>${esc(e.payee)}</b><b>${vt(e.amount)}</b></div><div class="row sub"><span>${esc(e.category)}${e.description ? `, ${esc(e.description)}` : ''}</span><span>${e.foreignAmount === null ? '' : foreign(e.currency, e.foreignAmount)}</span></div>${x ? `<div class="warn">${esc(issueText(x))}</div>` : ''}</div></button>`;
    };
    return `${bar(link('home', 'Back'), i.reference || 'Imprest', open ? link('edit', 'Edit', true) : '')}${staleNote()}${note()}
    <div class="card"><b>${esc(i.purpose)}</b>${balance(r)}${due(i)}</div>
    ${open ? '<button data-a="spend">Add spending</button>' : ''}${r.items.length || !open ? `<button class="${open ? 'quiet' : ''}" data-a="retire">${open ? 'Check and retire' : 'View retirement'}</button>` : ''}
    ${newest.length ? '' : '<p class="wait" style="padding:16px">Nothing spent yet. Add each payment as you make it.</p>'}
    ${[...new Set(newest.map((e) => e.date))].map((d) => {
      const day = newest.filter((e) => e.date === d);
      return `<div class="row"><h2>${showDay(d)}</h2><span class="sub">${vt(day.reduce((t, e) => t + e.amount, 0))}</span></div><div class="card list">${day.map(item).join('')}</div>`;
    }).join('')}`;
  },

  edit() {
    const f = state.draft, er = f.tried ? editErrors(f) : {};
    const used = new Set(expenses.filter((e) => e.imprestId === f.id).map((e) => e.currency));
    const free = Object.keys(CURRENCIES).filter((c) => !f.currencies.some((x) => x.code === c));
    return `${bar(link('cancel', 'Cancel'), f.isNew ? 'New imprest' : 'Edit imprest')}
    <div class="card">${field('amount', 'Amount issued (VT)', f.amount, { cls: 'money', attr: 'inputmode="numeric" data-type="vt"', error: er.amount })}${field('purpose', 'Purpose', f.purpose, { attr: 'placeholder="For example, site visit to Tanna"', error: er.purpose })}
    ${field('reference', 'Imprest reference (optional)', f.reference)}${field('holder', 'Imprest holder', f.holder, { error: er.holder })}</div>
    <div class="card">${date('dateIssued', 'Date issued', f.dateIssued)}${date('retireBy', 'Retire by (optional)', f.retireBy)}${er.retireBy ? `<p class="bad" role="alert">${er.retireBy}</p>` : ''}</div>
    ${f.currencies.map((c, n) => `<div class="card"><div class="row"><h2>${esc(CURRENCIES[c.code])} (${c.code})</h2>${used.has(c.code) ? '<span></span>' : `<button class="small" data-a="dropCurrency" data-n="${n}">Remove</button>`}</div>
      ${field(`rate${n}`, `VT for 1 ${c.code}, from your exchange slip`, c.rate, { attr: `inputmode="decimal" data-type="rate" data-n="${n}" data-k="rate"`, error: f.tried && !parseRate(c.rate) ? 'Enter the rate on your exchange slip.' : '' })}
      ${field(`source${n}`, 'Bank and date (optional)', c.source, { attr: `data-n="${n}" data-k="source"` })}
      <p class="warn" id="far${n}" aria-live="polite">${far(c.rate, c.code)}</p><p class="sub">As a guide, the market rate was VT ${GUIDE[c.code]} on ${showDay(GUIDE_DAY)}.</p></div>`).join('')}
    ${free.length ? `<label><span class="label">Foreign currency, for overseas trips</span><select id="addCurrency" data-pick="currency"><option value="">Add a currency</option>${free.map((c) => `<option value="${c}">${esc(CURRENCIES[c])} (${c})</option>`).join('')}</select></label>` : ''}
    ${note()}<button data-a="saveImprest" ${busy ? 'disabled' : ''}>${busy ? 'Saving' : 'Save imprest'}</button>${f.isNew ? '' : '<button class="danger" data-a="deleteImprest">Delete imprest</button>'}`;
  },

  spend() {
    const f = state.draft, i = current(), k = money(f), er = f.tried ? spendErrors(f) : {}, unit = k.foreign ? f.code : 'VT';
    const type = k.foreign ? 'inputmode="decimal" data-type="minor"' : 'inputmode="numeric" data-type="vt"';
    const photoBtn = (label, cap) => `<div class="btn quiet pick ${busy ? 'busy' : ''}">${label}<input type="file" accept="image/*" ${cap} aria-label="${label}" data-pick="photo"></div>`;
    return `${bar(link('cancel', 'Cancel'), f.isNew ? 'Add spending' : 'Edit spending')}
    <div class="card">${i.currencies.length ? `<div class="seg">${[...i.currencies.map((c) => [c.code, i.currencies.length > 1 ? c.code : CURRENCIES[c.code]]), ['VUV', 'Vatu']].map(([c, name]) => `<button data-a="currency" data-c="${c}" aria-pressed="${c === f.code}">${esc(name)}</button>`).join('')}</div>` : ''}
    ${field('amount', `Amount spent (${unit})`, f.amount, { cls: 'money', attr: type, error: er.amount })}
    ${k.foreign ? `<div class="two"><div>${field('ownRate', `VT for 1 ${f.code}`, f.ownRate ?? rateText(k.rate), { attr: 'inputmode="decimal" data-type="rate"', error: er.rate })}</div><div><div class="label">In vatu</div><div id="vatu" style="font-size:20px;font-weight:700;line-height:48px">${vt(k.spentVt)}</div></div></div>
      <p class="sub" id="rateNote">${rateSays(f)}</p><p class="warn" id="farOwn" aria-live="polite">${f.ownRate === null ? '' : far(f.ownRate, f.code)}</p><button class="quiet" id="bankRate" data-a="bankRate" ${f.ownRate === null ? 'hidden' : ''}>Use my bank rate</button>` : ''}
    ${field('payee', 'Paid to', f.payee, { attr: 'placeholder="Shop, driver or hotel"', error: er.payee })}${field('description', 'What it was for (optional)', f.description)}${date('date', 'Date', f.date)}
    <div><div class="label">Category</div><div class="chips">${CATEGORIES.map((c) => `<button data-a="category" data-c="${c}" aria-pressed="${c === f.category}">${c}</button>`).join('')}</div></div></div>
    <div class="card"><h2>${f.receipts.length > 1 ? 'Receipts' : 'Receipt'}</h2>
    ${f.receipts.map((r, n) => `<div class="receipt"><div class="shot">${r.photo ? `<img src="${photoUrl(r.photo)}" alt="Receipt photo">` : 'Paper only'}</div><div class="stack">${field(`ramount${n}`, `Amount on receipt (${unit})`, f.follows && f.receipts.length === 1 ? f.amount : r.amount, { attr: `${type} data-r="${n}" data-k="amount"` })}${field(`rno${n}`, 'Receipt no. (optional)', r.number, { attr: `data-r="${n}" data-k="number"` })}<button class="small" data-a="dropReceipt" data-n="${n}">Remove receipt</button></div></div>`).join('')}
    <p class="warn" id="gap" aria-live="polite">${gapSays(f)}</p>${f.receipts.length ? '<div class="label" style="margin:0">Add another receipt</div>' : ''}
    ${assets ? `<div class="two">${photoBtn(busy === 'photo' ? 'Adding' : 'Camera', 'capture="environment"')}${photoBtn('Photos', '')}</div>` : ''}<button class="quiet" data-a="paper">Paper receipt, no photo</button>
    <label id="whyBox" ${f.receipts.length && !k.gap ? 'hidden' : ''}><span>${f.receipts.length ? 'Why the amounts differ' : 'If there is no receipt, say why'}</span><textarea id="noReceiptReason" data-f="noReceiptReason" ${f.receipts.length ? '' : 'placeholder="For example, bus driver does not give receipts"'}>${esc(f.noReceiptReason)}</textarea></label></div>
    ${note()}<button data-a="saveSpend" ${busy ? 'disabled' : ''}>${busy === 'save' ? 'Saving' : 'Save spending'}</button>${f.isNew ? '' : '<button class="danger" data-a="deleteSpend">Delete spending</button>'}`;
  },

  retire() {
    const i = current(), r = reconcile(i, itemsOf(i)), open = !i.retiredOn;
    const used = i.currencies.filter((c) => r.items.some((e) => e.currency === c.code));
    return `${bar(link('imprest', 'Back'), 'Retire imprest')}${staleNote()}
    <div class="card lines">${row('Imprest issued', vt(r.issued))}${row('Total spent', vt(r.spent))}${row(balanceLabel(r.balance), vt(Math.abs(r.balance)), 'total')}</div>
    <div class="card lines">${row('Total spent', vt(r.spent))}${row('Total of receipts', vt(r.receiptTotal))}${row('Difference', vt(r.difference), r.difference ? 'total gap' : 'total')}</div>
    ${used.length ? `<p class="sub">${used.map((c) => `1 ${c.code} = VT ${rateText(c.bankRate)}, your bank rate.`).join(' ')}</p>` : ''}
    ${r.issues.length ? `<h2>Items that do not match</h2><div class="card list">${r.issues.map((x) => `<button class="item" data-a="spend" data-id="${x.expense.id}" ${open ? '' : 'disabled'}><div><div class="row"><b>${x.itemNo}. ${esc(x.expense.payee)}</b><b>${vt(x.expense.amount)}</b></div><div class="warn">${esc(issueText(x))}</div><div class="sub ${x.expense.noReceiptReason ? '' : 'bad'}">${esc(x.expense.noReceiptReason || (open ? 'No explanation yet. Tap to add one.' : 'No explanation given.'))}</div></div></button>`).join('')}</div>` : r.items.length ? '<p class="good">Every item has receipts that match what was spent.</p>' : ''}
    <h2>Report</h2><div class="card"><p>The PDF has the totals, the full spending history, the differences and your receipt photos. Write each item number on its paper receipt before you submit them.</p>
    ${r.balance > 0 ? (open ? field('refundRef', 'Refund receipt no. (optional)', state.draft?.refundRef ?? i.refundRef) : i.refundRef ? row('Refund receipt no.', i.refundRef) : '') : ''}
    ${downloads ? `<button data-a="pdf" ${busy ? 'disabled' : ''}>${busy === 'pdf' ? 'Making the PDF' : 'Save PDF report'}</button><button class="quiet" data-a="csv" ${busy ? 'disabled' : ''}>Save for Excel (CSV)</button>` : ' '}</div>
    ${note()}${open ? `<button class="quiet" data-a="markRetired" ${busy ? 'disabled' : ''}>Mark as retired</button>` : '<button class="danger" data-a="reopen">Reopen to correct something</button>'}`;
  },
};

function render(top) {
  if (fatal) { app.innerHTML = `<p class="wait">${esc(fatal)}</p>`; return; }
  if (!imprests || !expenses) return;
  if (state.view !== 'home' && state.view !== 'edit' && !current()) state = { view: 'home', id: null, draft: null };
  const focus = document.activeElement?.id;
  app.innerHTML = screens[state.view]();
  if (top) scrollTo(0, 0);
  else if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
}
const go = (view, patch = {}) => { message = ''; state = { ...state, draft: null, ...patch, view }; render(true); };

// ---------- forms ----------
const far = (text, code) => {
  const n = parseRate(text) / RATE_ONE;
  return n && GUIDE[code] && Math.abs(n / GUIDE[code] - 1) > 0.25 ? 'This is far from the market rate. Check it against your slip.' : '';
};
const editErrors = (f) => ({
  amount: parseVt(f.amount) ? '' : 'Enter the amount you were given.',
  purpose: f.purpose.trim() ? '' : 'Enter what the imprest is for.',
  holder: f.holder.trim() ? '' : 'Enter your name as it should appear on the report.',
  retireBy: f.retireBy && f.retireBy < f.dateIssued ? 'The retirement date is before the date issued.' : '',
  rates: f.currencies.every((c) => parseRate(c.rate)) ? '' : 'x',
});
const spendErrors = (f) => ({ amount: money(f).spent ? '' : 'Enter the amount you spent.', payee: f.payee.trim() ? '' : 'Enter who you paid.', rate: money(f).rate ? '' : 'Enter the exchange rate.' });

/** Works in whole vatu, or in hundredths of the foreign currency. */
function money(f) {
  const isForeign = f.code !== 'VUV', parse = isForeign ? parseMinor : parseVt;
  const rate = !isForeign ? RATE_ONE : f.ownRate !== null ? parseRate(f.ownRate) : (current().currencies.find((c) => c.code === f.code)?.bankRate ?? 0);
  const spent = parse(f.amount);
  const parts = f.receipts.map((r) => (f.follows && f.receipts.length === 1 ? spent : parse(r.amount)));
  const total = parts.reduce((a, b) => a + b, 0), toVt = (n) => (isForeign ? toVatu(n, rate) : n);
  return { foreign: isForeign, rate, spent, parts, gap: spent - total, spentVt: toVt(spent), gapVt: toVt(spent) - toVt(total) };
}
const rateSays = (f) => (f.ownRate !== null ? 'Your own rate for this item.' : 'Your bank rate for this imprest.');
function gapSays(f) {
  const k = money(f);
  if (!f.receipts.length || !k.gap) return '';
  const t = k.foreign ? `${foreign(f.code, Math.abs(k.gap))} (${vt(Math.abs(k.gapVt))})` : vt(Math.abs(k.gap));
  return k.gap > 0 ? `${t} of this spending is not on a receipt.` : `Receipts are ${t} more than you spent.`;
}
const unitText = (f, n) => (f.code === 'VUV' ? group(n) : minorText(n));
function addReceipt(photo) {
  const f = state.draft, k = money(f);
  if (f.receipts.length) {
    f.receipts = f.receipts.map((r, i) => ({ ...r, amount: unitText(f, k.parts[i]) }));
    f.follows = false;
  }
  f.receipts.push({ number: '', amount: f.receipts.length && k.gap > 0 ? unitText(f, k.gap) : '', photo });
}

app.addEventListener('input', (ev) => {
  const el = ev.target, d = el.dataset, f = state.draft;
  if (!d.f) return;
  const told = el.closest('label')?.nextElementSibling;
  if (told?.matches('.bad')) told.remove();
  if (d.type) {
    const v = d.type === 'vt' ? typedVt(el.value) : typedDecimal(el.value, d.type === 'rate' ? 4 : 2);
    if (v !== el.value) el.value = v;
  }
  if (state.view === 'retire') { state.draft = { refundRef: el.value }; return; }
  if (d.r !== undefined) { f.receipts[d.r][d.k] = el.value; if (d.k === 'amount') f.follows = false; }
  else if (d.n !== undefined) { f.currencies[d.n][d.k] = el.value; document.getElementById(`far${d.n}`).textContent = far(f.currencies[d.n].rate, f.currencies[d.n].code); }
  else f[d.f] = el.value;
  if (state.view !== 'spend') return;
  // Only the worked-out text changes while typing, so the keyboard never closes.
  const k = money(f), set = (id, t) => { const x = document.getElementById(id); if (x) x.textContent = t; };
  if (f.follows && f.receipts.length === 1 && d.f === 'amount') document.getElementById('ramount0').value = f.amount;
  set('vatu', vt(k.spentVt)); set('gap', gapSays(f)); set('rateNote', rateSays(f)); set('farOwn', f.ownRate === null ? '' : far(f.ownRate, f.code));
  if (k.foreign) document.getElementById('bankRate').hidden = f.ownRate === null;
  document.getElementById('whyBox').hidden = !!f.receipts.length && !k.gap;
});

app.addEventListener('change', async (ev) => {
  const el = ev.target;
  if (el.dataset.pick === 'currency' && el.value) {
    state.draft.currencies.push({ code: el.value, rate: '', source: '' });
    render();
  }
  if (el.dataset.pick === 'backup' && el.files[0]) {
    const file = el.files[0];
    if (!(await ask('Restore this backup?', 'Its records are added to this phone. Any that are already here go back to how they were in the backup.', 'Restore', 'Cancel'))) return render();
    if (await work('save', 'The backup was not restored.', async () => restoreBackup(await file.text()))) location.reload();
  }
  if (el.dataset.pick === 'photo' && el.files[0]) {
    const draft = state.draft, file = el.files[0];
    busy = 'photo'; message = ''; render();
    try {
      const up = await assets.upload(await shrink(file));
      if (state.draft !== draft) dropPhotos([up.id]);
      else { draft.added.push(up.id); addReceipt(up.id); }
    } catch (e) { message = `The photo was not added. ${e?.message ?? ''}`; }
    busy = false; render();
  }
});

/** Keeps the receipt readable in print at a fraction of the size. */
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('This picture could not be read.')); img.src = url; });
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('This picture could not be read.'))), 'image/jpeg', 0.72));
  } finally { URL.revokeObjectURL(url); }
}

const dialog = document.getElementById('ask');
const ask = (title, text, yes, no, danger) => new Promise((done) => {
  const $ = (id) => document.getElementById(id);
  $('askTitle').textContent = title; $('askText').textContent = text; $('askYes').textContent = yes; $('askNo').textContent = no;
  $('askYes').style.background = danger ? 'var(--red)' : '';
  let answer = false;
  $('askYes').onclick = () => { answer = true; dialog.close(); };
  $('askNo').onclick = () => dialog.close();
  dialog.onclose = () => done(answer);
  dialog.showModal();
});

async function work(kind, problem, fn) {
  busy = kind; message = ''; render();
  try { await fn(); busy = false; render(); return true; }
  catch (e) { busy = false; message = `${problem} ${e?.message ?? ''}`; render(); return false; }
}
const saveFile = async (name, data) => {
  try { await downloads.save({ filename: name, data }); }
  catch (e) { if (e?.code !== 'declined') throw e; }
};

const actions = {
  home: () => go('home', { id: null }),
  open: (d) => go('imprest', { id: +d.id }),
  imprest: () => go('imprest'),
  retire: () => go('retire'),
  new() {
    const last = [...imprests].sort((a, b) => b.id - a.id)[0];
    go('edit', { id: null, draft: { isNew: true, id: newId(), amount: '', purpose: '', reference: '', holder: last?.holder ?? '', dateIssued: today(), retireBy: '', currencies: [] } });
  },
  edit() {
    const i = current();
    go('edit', { draft: { ...i, amount: group(i.amount), retireBy: i.retireBy ?? '', currencies: i.currencies.map((c) => ({ code: c.code, rate: rateText(c.bankRate), source: c.source })) } });
  },
  spend(d) {
    const from = state.view, i = current(), mine = itemsOf(i);
    const e = d.id ? mine.find((x) => x.id === +d.id) : null;
    const base = { from, added: [] };
    if (e) {
      const t = (vtAmount, minor) => (minor === null ? group(vtAmount) : minorText(minor));
      const one = e.receipts.length === 1 && e.receipts[0].amount === e.amount && e.receipts[0].foreignAmount === e.foreignAmount;
      return go('spend', { draft: { ...base, id: e.id, date: e.date, payee: e.payee, description: e.description, category: e.category, noReceiptReason: e.noReceiptReason, code: e.currency, amount: t(e.amount, e.foreignAmount), ownRate: e.rateKind === 'own' ? rateText(e.rate) : null, receipts: e.receipts.map((r) => ({ number: r.number, photo: r.photo, amount: t(r.amount, r.foreignAmount) })), follows: one || !e.receipts.length, before: e.receipts.map((r) => r.photo).filter(Boolean) } });
    }
    const last = mine.sort((a, b) => b.id - a.id)[0]?.currency;
    go('spend', { draft: { ...base, isNew: true, id: newId(), date: today(), payee: '', description: '', category: 'Transport', noReceiptReason: '', code: i.currencies.some((c) => c.code === last) ? last : 'VUV', amount: '', ownRate: null, receipts: [], follows: true, before: [] } });
  },
  cancel() {
    const f = state.draft;
    if (f.added) dropPhotos(f.added);
    if (state.view === 'spend') go(f.from); else if (state.id) go('imprest'); else go('home');
  },
  currency(d) {
    const f = state.draft;
    if (d.c === f.code) return;
    // Keeps the number typed. Cents are dropped going to vatu, which has none.
    const convert = (t) => (d.c === 'VUV' ? typedVt(t.split('.')[0]) : typedDecimal(f.code === 'VUV' ? t.replace(/,/g, '') : t, 2));
    f.amount = convert(f.amount);
    f.receipts.forEach((r) => { r.amount = convert(r.amount); });
    f.ownRate = null; f.code = d.c; render();
  },
  bankRate() { state.draft.ownRate = null; render(); },
  category(d) { state.draft.category = d.c; render(); },
  paper() { addReceipt(null); render(); },
  dropReceipt(d) { state.draft.receipts.splice(+d.n, 1); if (!state.draft.receipts.length) state.draft.follows = true; render(); },
  dropCurrency(d) { state.draft.currencies.splice(+d.n, 1); render(); },

  async saveImprest() {
    const f = state.draft; f.tried = true;
    if (Object.values(editErrors(f)).some(Boolean)) { render(); document.querySelector('.bad')?.scrollIntoView({ block: 'center' }); return; }
    const old = imprests.find((i) => i.id === f.id);
    const doc = { id: f.id, amount: parseVt(f.amount), purpose: f.purpose.trim(), reference: f.reference.trim(), holder: f.holder.trim(), dateIssued: f.dateIssued || today(), retireBy: f.retireBy || null, retiredOn: old?.retiredOn ?? null, refundRef: old?.refundRef ?? '', currencies: f.currencies.map((c) => ({ code: c.code, mode: 'bank', bankRate: parseRate(c.rate), source: c.source.trim() })) };
    if (await work('save', 'The imprest was not saved.', () => put('imprests', doc))) { keep(imprests, doc); go('imprest', { id: f.id }); }
  },
  async saveSpend() {
    const f = state.draft; f.tried = true;
    if (Object.values(spendErrors(f)).some(Boolean)) { render(); document.querySelector('.bad')?.scrollIntoView({ block: 'center' }); return; }
    const k = money(f), parts = k.foreign ? receiptsToVatu(k.parts, k.rate) : k.parts;
    const doc = { id: f.id, imprestId: state.id, date: f.date || today(), payee: f.payee.trim(), description: f.description.trim(), category: f.category, amount: k.spentVt, noReceiptReason: f.receipts.length && !k.gap ? '' : f.noReceiptReason.trim(), currency: f.code, foreignAmount: k.foreign ? k.spent : null, rate: k.rate, rateKind: !k.foreign ? null : f.ownRate !== null ? 'own' : 'bank', rateDate: null, receipts: f.receipts.map((r, i) => ({ id: i, number: r.number.trim(), amount: parts[i], foreignAmount: k.foreign ? k.parts[i] : null, photo: r.photo })) };
    if (await work('save', 'The spending was not saved.', () => put('expenses', doc))) {
      const kept = new Set(f.receipts.map((r) => r.photo));
      dropPhotos([...f.before, ...f.added].filter((p) => !kept.has(p)));
      keep(expenses, doc); go(f.from);
    }
  },
  async deleteSpend() {
    const f = state.draft;
    if (!(await ask('Delete this spending?', 'The record and its receipt photos will be deleted. This cannot be undone.', 'Delete', 'Keep it', true))) return;
    if (await work('save', 'The spending was not deleted.', () => drop('expenses', f.id))) { dropPhotos([...f.before, ...f.added]); expenses = expenses.filter((e) => e.id !== f.id); go(f.from); }
  },
  async deleteImprest() {
    const id = state.draft.id, mine = expenses.filter((e) => e.imprestId === id);
    if (!(await ask('Delete this imprest?', 'All its spending records and receipt photos will be deleted. This cannot be undone.', 'Delete', 'Keep it', true))) return;
    if (await work('save', 'The imprest was not fully deleted.', async () => { for (const e of mine) await drop('expenses', e.id); await drop('imprests', id); })) {
      dropPhotos(mine.flatMap((e) => e.receipts.map((r) => r.photo)));
      expenses = expenses.filter((e) => e.imprestId !== id); imprests = imprests.filter((i) => i.id !== id); go('home', { id: null });
    }
  },
  backup: () => work('save', 'The backup was not made.', async () => downloads.save({ filename: `Imprest backup ${today()}.json`, data: await makeBackup() })),
  pdf() {
    const i = { ...current(), refundRef: (state.draft?.refundRef ?? current().refundRef).trim() };
    return work('pdf', 'The PDF was not made.', async () => {
      const { blob, missing } = await makePdf(i, reconcile(i, itemsOf(i)));
      await saveFile(`${fileBase(i)}.pdf`, blob);
      if (missing) message = `${missing} receipt photo${missing === 1 ? ' was' : 's were'} not found and left out of the PDF.`;
    });
  },
  csv() {
    const i = { ...current(), refundRef: (state.draft?.refundRef ?? current().refundRef).trim() };
    return work('csv', 'The file was not made.', () => saveFile(`${fileBase(i)}.csv`, reportCsv(i, reconcile(i, itemsOf(i)))));
  },
  async markRetired() {
    const i = current(), n = reconcile(i, itemsOf(i)).unexplained;
    if (!(await ask('Mark as retired?', n ? `${n} item${n === 1 ? ' has' : 's have'} a receipt difference with no explanation. You can still retire, and the report will say so.` : 'Spending will be locked. You can reopen the imprest if something needs correcting.', 'Retire', 'Not yet'))) return;
    const doc = { ...i, retiredOn: today(), refundRef: (state.draft?.refundRef ?? i.refundRef).trim() };
    if (await work('save', 'The change was not saved.', () => put('imprests', doc))) { keep(imprests, doc); go('retire'); }
  },
  async reopen() {
    const doc = { ...current(), retiredOn: null };
    if (await work('save', 'The change was not saved.', () => put('imprests', doc))) { keep(imprests, doc); go('retire'); }
  },
};
/** Shows a confirmed save straight away, before the live copy arrives. */
const keep = (list, doc) => { const n = list.findIndex((x) => x.id === doc.id); if (n < 0) list.push(doc); else list[n] = doc; };

app.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-a]');
  if (el && !(busy && el.dataset.a !== 'cancel')) actions[el.dataset.a](el.dataset);
});

// ---------- start ----------
async function start() {
  try { ({ db, assets } = await openStore()); }
  catch { fatal = 'This phone is not letting the app store records. Turn off Private Browsing, then open it again.'; return render(); }
  guideRates().then((g) => {
    if (!g) return;
    for (const c of Object.keys(GUIDE)) if (g.vuv[c.toLowerCase()] > 0) GUIDE[c] = +(1 / g.vuv[c.toLowerCase()]).toPrecision(4);
    GUIDE_DAY = g.date;
  });
  const slow = setTimeout(() => { if (!imprests || !expenses) app.innerHTML = '<p class="wait">Your records have not loaded yet. Check your internet. This page keeps trying.</p>'; }, 10000);
  const fresh = {};
  const listen = (kind, take) => db.collection(kind).onSnapshot((snap) => {
    take(snap.docs.map((x) => ({ ...structuredClone(x.data()), id: +x.id })));
    fresh[kind] = !snap.metadata.fromCache;
    stale = !(fresh.imprests && fresh.expenses);
    if (imprests && expenses) clearTimeout(slow);
    // A form that is open stays as it is while someone is typing in it.
    if (!app.querySelector('[data-f]')) render();
  }, () => { clearTimeout(slow); fatal = 'Your records could not be read. Close the app and open it again.'; if (!state.draft) render(); else { message = fatal; fatal = ''; render(); } });
  listen('imprests', (x) => { imprests = x; });
  listen('expenses', (x) => { expenses = x; });
}
start();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
