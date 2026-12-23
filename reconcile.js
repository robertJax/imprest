const receiptSum = (receipts) => receipts.reduce((t, r) => t + r.amount, 0);
function reconcile(imprest, expenses) {
  const items = [...expenses].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const issues = [];
  const categories = /* @__PURE__ */ new Map();
  let spent = 0;
  let receiptTotal = 0;
  let covered = 0;
  items.forEach((expense, i) => {
    const sum = receiptSum(expense.receipts);
    spent += expense.amount;
    receiptTotal += sum;
    covered += Math.min(sum, expense.amount);
    categories.set(expense.category, (categories.get(expense.category) ?? 0) + expense.amount);
    const gap = expense.amount - sum;
    const foreignGap = expense.foreignAmount === null ? null : expense.foreignAmount - expense.receipts.reduce((t, r) => t + (r.foreignAmount ?? 0), 0);
    const kind = expense.receipts.length === 0 ? "none" : gap > 0 ? "short" : gap < 0 ? "over" : null;
    if (kind) issues.push({ expense, itemNo: i + 1, kind, receiptTotal: sum, gap, foreignGap });
  });
  return {
    items,
    issued: imprest.amount,
    spent,
    receiptTotal,
    covered,
    uncovered: spent - covered,
    difference: spent - receiptTotal,
    balance: imprest.amount - spent,
    // Judged item by item: one receipt over and another short can cancel out in the totals.
    issues,
    unexplained: issues.filter((i) => !i.expense.noReceiptReason.trim()).length,
    awaitingRate: items.filter((e) => e.rateKind === "daily" && e.rateDate !== e.date).length,
    byCategory: [...categories].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount)
  };
}
export {
  receiptSum,
  reconcile
};
