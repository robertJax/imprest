import { showDay, today, vt, group } from "./format.js";
import { foreign, minorText, rateText } from "./fx.js";
import { receiptSum } from "./reconcile.js";
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
function issueText(i) {
  const also = i.foreignGap === null ? "" : ` (${foreign(i.expense.currency, Math.abs(i.foreignGap))})`;
  if (i.kind === "none") return `No receipt${also}`;
  return `Receipt is ${vt(Math.abs(i.gap))} ${i.kind === "short" ? "less" : "more"} than spent${also}`;
}
function rateNote(e) {
  if (e.rateKind === "own") return "own rate";
  if (e.rateKind === "bank") return "bank rate";
  if (e.rateKind !== "daily") return "";
  return e.rateDate && e.rateDate !== e.date ? `daily rate of ${showDay(e.rateDate)}` : "daily rate";
}
const paid = (e) => e.foreignAmount === null ? vt(e.amount) : foreign(e.currency, e.foreignAmount);
const currencyLines = (imprest, items) => imprest.currencies.filter((c) => items.some((e) => e.currency === c.code)).map(
  (c) => c.mode === "bank" && c.bankRate ? `1 ${c.code} = VT ${rateText(c.bankRate)}, bank rate${c.source ? ` (${c.source})` : ""}` : `${c.code}: daily market rate for each spending date (currency-api)`
);
const balanceLabel = (balance) => balance > 0 ? "Unspent, to be refunded" : balance < 0 ? "Overspent" : "Balance";
const fileBase = (imprest) => `Imprest ${imprest.reference || imprest.purpose}`.replace(/[^\p{L}\p{N} ._-]+/gu, "-").slice(0, 60).trim();
const cell = (v) => typeof v === "number" ? String(v) : `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
function reportCsv(imprest, r) {
  const rows = [
    ["Imprest", imprest.reference],
    ["Purpose", imprest.purpose],
    ["Holder", imprest.holder],
    ["Issued", r.issued],
    ["Spent", r.spent],
    ["Receipts", r.receiptTotal],
    ["Spent less receipts", r.difference],
    ["Balance", r.balance],
    [],
    ["Item", "Date", "Paid to", "Details", "Category", "Receipt no.", "Currency", "Amount paid", "Rate (VT)", "Rate from", "Spent (VT)", "Receipts (VT)", "Difference (VT)", "Explanation"],
    ...r.items.map((e, i) => {
      const sum = receiptSum(e.receipts);
      return [
        i + 1,
        e.date,
        e.payee,
        e.description,
        e.category,
        e.receipts.map((x) => x.number).filter(Boolean).join("; "),
        e.currency,
        Number(minorText(e.foreignAmount ?? e.amount * 100)),
        Number(rateText(e.rate)),
        rateNote(e),
        e.amount,
        sum,
        e.amount - sum,
        e.noReceiptReason
      ];
    })
  ];
  return "\uFEFF" + rows.map((row) => row.map(cell).join(",")).join("\r\n");
}
export {
  balanceLabel,
  fileBase,
  issueText,
  rateNote,
  reportCsv,
};
